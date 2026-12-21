"use client";

import { usePathname, useSearchParams } from "next/navigation";
import posthog from "posthog-js";
import { Suspense, useEffect } from "react";

import { cleanUrl, outboundDomain, pageInfo } from "../analytics";

let ready = false;

/** Send one event. A missing project key, a blocker or an SDK error never reaches the page. */
export function track(event: string, properties: Record<string, unknown> = {}) {
  if (!ready) return;
  try {
    posthog.capture(event, properties);
  } catch {
    // Telemetry must not interrupt the page.
  }
}

/**
 * Anonymous, cookieless visit analytics for the public site. Keeps where a visit came from (referring domain,
 * search engine, UTM tags), drops full URLs, query strings and referrer paths, and never identifies a person.
 */
export function Analytics({ projectKey, host }: { projectKey: string; host: string }) {
  useEffect(() => {
    if (!projectKey || posthog.__loaded) return;
    posthog.init(projectKey, {
      api_host: host,
      persistence: "localStorage",
      person_profiles: "identified_only",
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: true,
      disable_session_recording: true,
      capture_performance: false,
      capture_exceptions: false,
      capture_dead_clicks: false,
      enable_heatmaps: false,
      disable_surveys: true,
      advanced_disable_feature_flags: true,
      disable_external_dependency_loading: true,
      save_referrer: true,
      save_campaign_params: true,
      // Domains of referrers stay; their full addresses (search terms, private paths) do not.
      property_denylist: ["$referrer", "$initial_referrer", "$search_keyword", "$initial_current_url"],
      before_send: (event) => {
        if (!event) return null;
        event.properties = {
          ...pageInfo(window.location.pathname, window.location.search),
          ...event.properties,
          $current_url: cleanUrl(window.location.href),
          // PostHog's Web analytics reads paths from $pathname; page_path is the same value for our own insights.
          $pathname: window.location.pathname,
          page_path: window.location.pathname,
          site: "whatcompaniesuse",
          is_test: process.env.NODE_ENV !== "production" || !/whatcompaniesuse\.com$/.test(window.location.hostname),
        };
        for (const key of ["$set", "$set_once"]) {
          const value = event[key as "$set"] as Record<string, unknown> | undefined;
          if (value) for (const field of ["$referrer", "$initial_referrer", "$initial_current_url", "$current_url", "$pathname", "$initial_pathname"]) delete value[field];
        }
        return event;
      },
    });
    ready = true;
    // One delegated listener sees every link out, including evidence sources, without touching each component.
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!link) return;
      const domain = outboundDomain(link.getAttribute("href") ?? "", window.location.hostname);
      if (domain) track("outbound_clicked", { domain, source_link: Boolean(link.closest(".evidence")) });
    };
    document.addEventListener("click", onClick, { capture: true });
    // Middle-clicks open a tab without a click event.
    const onAux = (event: MouseEvent) => { if (event.button === 1) onClick(event); };
    document.addEventListener("auxclick", onAux, { capture: true });
  }, [projectKey, host]);
  if (!projectKey) return null;
  return <Suspense fallback={null}><Pageviews /></Suspense>;
}

function Pageviews() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => {
    // Wait a tick so the first pageview follows init in the parent effect.
    const timer = setTimeout(() => track("$pageview"), 0);
    return () => clearTimeout(timer);
  }, [pathname, search]);
  return null;
}
