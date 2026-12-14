import { execute, query, withTransaction } from "./db";
import { storeRemoteImage } from "./stored-images";
import type { YcProfileExtras } from "./yc-company-page";

export type YcExtrasSaveStats = {
  imagesDownloaded: number;
  imagesReused: number;
  imageFailures: number;
  foundersUpdated: number;
  formerFoundersAdded: number;
  launches: number;
  photos: number;
  answers: number;
};

export function founderImageKey(founder: { ycUserId?: number | null; fullName: string }, companyId: number) {
  return founder.ycUserId ? `yc/founder/${founder.ycUserId}` : `yc/founder/c${companyId}-${slugify(founder.fullName)}`;
}

function slugify(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "unknown";
}

function toTimestamp(value: string | null) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/**
 * Persist the structured parts of a YC company page that the markdown snapshot leaves out:
 * founder headshots and YC ids (current and former founders), the primary partner, launches,
 * company photos and the "Hear from the founders" answers.
 *
 * Images arrive as signed URLs that expire about an hour after the page fetch, so call this
 * right after fetching the page. Image downloads happen before the transaction; a failed
 * image never blocks the text data.
 */
export async function saveYcProfileExtras(companyId: number, extras: YcProfileExtras): Promise<YcExtrasSaveStats> {
  const stats: YcExtrasSaveStats = {
    imagesDownloaded: 0,
    imagesReused: 0,
    imageFailures: 0,
    foundersUpdated: 0,
    formerFoundersAdded: 0,
    launches: extras.launches.length,
    photos: extras.photos.length,
    answers: extras.answers.length,
  };

  const storeImage = async (params: Parameters<typeof storeRemoteImage>[0]) => {
    try {
      const stored = await storeRemoteImage(params);
      if (stored?.downloaded) stats.imagesDownloaded += 1;
      else if (stored) stats.imagesReused += 1;
      return stored;
    } catch (error) {
      stats.imageFailures += 1;
      console.warn(`Image ${params.key} failed: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  };

  const founderImages = new Map<string, { key: string; sourcePath: string }>();
  for (const founder of extras.founders) {
    const stored = await storeImage({
      key: founderImageKey(founder, companyId),
      url: founder.avatarUrl,
      source: "yc_founder_avatar",
      variant: "avatar",
    });
    if (stored) founderImages.set(founder.fullName, stored);
  }

  const partnerImage = extras.partner
    ? await storeImage({
        key: `yc/partner/${extras.partner.id}`,
        url: extras.partner.avatarUrl,
        source: "yc_partner_avatar",
        variant: "avatar",
      })
    : null;

  const photoImages = new Map<number, { key: string; sourcePath: string }>();
  for (const photo of extras.photos) {
    const stored = await storeImage({ key: `yc/photo/${photo.id}`, url: photo.url, source: "yc_company_photo", variant: "photo" });
    if (stored) photoImages.set(photo.id, stored);
  }

  await withTransaction(async (client) => {
    if (extras.partner) {
      await execute(
        `
          INSERT INTO yc_partners (id, full_name, headshot_key, headshot_source_path, updated_at)
          VALUES (@id, @full_name, @headshot_key, @headshot_source_path, NOW())
          ON CONFLICT (id) DO UPDATE SET
            full_name = EXCLUDED.full_name,
            headshot_key = COALESCE(EXCLUDED.headshot_key, yc_partners.headshot_key),
            headshot_source_path = COALESCE(EXCLUDED.headshot_source_path, yc_partners.headshot_source_path),
            updated_at = NOW()
        `,
        {
          id: extras.partner.id,
          full_name: extras.partner.fullName,
          headshot_key: partnerImage?.key ?? null,
          headshot_source_path: partnerImage?.sourcePath ?? null,
        },
        client,
      );
    }

    await execute(
      `UPDATE companies SET yc_partner_id = @partner_id, yc_extras_fetched_at = NOW(), yc_extras_error = NULL WHERE id = @id`,
      { id: companyId, partner_id: extras.partner?.id ?? null },
      client,
    );

    const existing = await query<{ full_name: string }>(
      "SELECT full_name FROM founders WHERE company_id = @company_id",
      { company_id: companyId },
      client,
    );
    const existingNames = new Set(existing.map((row) => row.full_name));

    for (const founder of extras.founders) {
      const image = founderImages.get(founder.fullName) ?? null;
      const params = {
        company_id: companyId,
        full_name: founder.fullName,
        yc_user_id: founder.ycUserId ?? null,
        is_active: founder.isActive ?? true,
        headshot_key: image?.key ?? null,
        headshot_source_path: image?.sourcePath ?? null,
      };
      if (existingNames.has(founder.fullName)) {
        stats.foundersUpdated += await execute(
          `
            UPDATE founders SET
              yc_user_id = COALESCE(@yc_user_id, yc_user_id),
              is_active = @is_active,
              headshot_key = COALESCE(@headshot_key, headshot_key),
              headshot_source_path = COALESCE(@headshot_source_path, headshot_source_path),
              updated_at = NOW()
            WHERE company_id = @company_id AND full_name = @full_name
          `,
          params,
          client,
        );
      } else {
        // Former founders are not written by the snapshot upsert (it keeps current founders only).
        stats.formerFoundersAdded += await execute(
          `
            INSERT INTO founders (
              company_id, full_name, title, bio, linkedin_url, twitter_url, source,
              yc_user_id, is_active, headshot_key, headshot_source_path, created_at, updated_at
            ) VALUES (
              @company_id, @full_name, @title, @bio, @linkedin_url, @twitter_url, 'yc_profile',
              @yc_user_id, @is_active, @headshot_key, @headshot_source_path, NOW(), NOW()
            )
            ON CONFLICT (company_id, full_name) DO NOTHING
          `,
          { ...params, title: founder.title, bio: founder.bio, linkedin_url: founder.linkedinUrl, twitter_url: founder.twitterUrl },
          client,
        );
      }
    }

    // Founders that are no longer on the page at all are kept but marked inactive.
    const onPage = extras.founders.map((founder) => founder.fullName);
    if (onPage.length > 0) {
      await execute(
        `UPDATE founders SET is_active = FALSE, updated_at = NOW()
         WHERE company_id = @company_id AND is_active AND NOT (full_name = ANY(@names::text[]))`,
        { company_id: companyId, names: toPgArray(onPage) },
        client,
      );
    }

    await execute("DELETE FROM company_launches WHERE company_id = @company_id", { company_id: companyId }, client);
    for (const launch of extras.launches) {
      await execute(
        `
          INSERT INTO company_launches (id, company_id, title, tagline, body, slug, url, yc_launch_url, vote_count, published_at, updated_at)
          VALUES (@id, @company_id, @title, @tagline, @body, @slug, @url, @yc_launch_url, @vote_count, @published_at, NOW())
          ON CONFLICT (id) DO UPDATE SET
            company_id = EXCLUDED.company_id, title = EXCLUDED.title, tagline = EXCLUDED.tagline, body = EXCLUDED.body,
            slug = EXCLUDED.slug, url = EXCLUDED.url, yc_launch_url = EXCLUDED.yc_launch_url,
            vote_count = EXCLUDED.vote_count, published_at = EXCLUDED.published_at, updated_at = NOW()
        `,
        {
          id: launch.id,
          company_id: companyId,
          title: launch.title,
          tagline: launch.tagline,
          body: launch.body,
          slug: launch.slug,
          url: launch.url,
          yc_launch_url: launch.ycLaunchUrl,
          vote_count: launch.voteCount,
          published_at: toTimestamp(launch.publishedAt),
        },
        client,
      );
    }

    await execute("DELETE FROM company_photos WHERE company_id = @company_id", { company_id: companyId }, client);
    for (const [position, photo] of extras.photos.entries()) {
      const image = photoImages.get(photo.id);
      await execute(
        `
          INSERT INTO company_photos (id, company_id, image_key, source_path, photo_type, position, updated_at)
          VALUES (@id, @company_id, @image_key, @source_path, @photo_type, @position, NOW())
          ON CONFLICT (id) DO UPDATE SET
            company_id = EXCLUDED.company_id, image_key = EXCLUDED.image_key, source_path = EXCLUDED.source_path,
            photo_type = EXCLUDED.photo_type, position = EXCLUDED.position, updated_at = NOW()
        `,
        {
          id: photo.id,
          company_id: companyId,
          image_key: image?.key ?? null,
          source_path: image?.sourcePath ?? null,
          photo_type: photo.photoType,
          position,
        },
        client,
      );
    }

    await execute("DELETE FROM company_founder_answers WHERE company_id = @company_id", { company_id: companyId }, client);
    for (const [position, answer] of extras.answers.entries()) {
      await execute(
        `
          INSERT INTO company_founder_answers (company_id, question_id, question, answer, position, updated_at)
          VALUES (@company_id, @question_id, @question, @answer, @position, NOW())
          ON CONFLICT (company_id, question_id) DO UPDATE SET
            question = EXCLUDED.question, answer = EXCLUDED.answer, position = EXCLUDED.position, updated_at = NOW()
        `,
        { company_id: companyId, question_id: answer.id, question: answer.question, answer: answer.answer, position },
        client,
      );
    }
  });

  return stats;
}

function toPgArray(values: string[]) {
  return `{${values.map((value) => `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",")}}`;
}
