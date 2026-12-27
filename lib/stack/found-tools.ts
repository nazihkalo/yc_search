import type { StackCategory } from "./providers";

// Tools the recursive crawl found by itself, sorted into buyer categories by a
// person. The crawl knows a company's site and customers but not what it sells,
// so a tool stays out of the category rankings until it is listed here or given
// a category with `npm run stack:vendors -- set`, which wins over this list.
//
// Leave out anything no category describes (hotel software, consultancies,
// storage): a wrong category is worse for a reader than none.
const list = (domains: string) => domains.trim().split(/\s+/);

export const FOUND_TOOLS: Partial<Record<StackCategory, string[]>> = {
  "foundational-llms": list("writer.com"),
  "agent-tools": list("mastra.ai kernel.sh"),
  "voice-ai-models-infrastructure": list("vapi.ai daily.co"),
  "image-video-ai": list("photoroom.com"),
  "data-warehouses": list("cloudera.com"),
  "app-db": list("neo4j.com percona.com aiven.io pingcap.com"),
  pipelines: list("informatica.com coalesce.io reducto.ai"),
  "business-intelligence": list("popsql.com getnao.io plecto.com"),
  cloud: list("ibm.com nutanix.com knoxsystems.com"),
  "web-hosting-and-site-builders": list("acquia.com pantheon.io duda.co instapage.com kontent.ai hygraph.com replo.app"),
  devops: list("circleci.com pulumi.com spacelift.io cloudbees.com bitrise.io perforce.com trunk.io swarmia.com readme.com gearset.com cypress.io momentic.ai smartbear.com konghq.com tyk.io wundergraph.com"),
  workflows: list("camunda.com"),
  observability: list("elastic.co splunk.com rootly.com paessler.com metaplane.dev"),
  "messaging-infrastructure": list("telnyx.com infobip.com bandwidth.com onesignal.com pubnub.com pusher.com textmagic.com svix.com"),
  "product-analytics-cdp-event-infrastructure": list("usertesting.com kameleoon.com appcues.com treasure.ai userinterviews.com dscout.com rallyuxr.com medallia.com alida.com"),
  "identity-providers": list("goteleport.com onelogin.com yubico.com lumos.com"),
  payments: list("plaid.com mollie.com tremendous.com"),
  "ai-support-bots": list("genesys.com aircall.io dialpad.com fin.ai livechat.com helpscout.com deskpro.com natterbox.com capacity.com open.cx parloa.com sleekflow.io superchat.com respond.io"),
  "project-management": list("aha.io productboard.com tempo.io teamwork.com zenhub.com slite.com rocketlane.com kantata.com process.st"),
  communication: list("webex.com kumospace.com"),
  "content-creation": list("vidyard.com riverside.com jitter.video"),
  "application-security": list("fossa.com endorlabs.com salt.security depthfirst.com"),
  "endpoint-security": list("huntress.com ninjaone.com ivanti.com trendmicro.com"),
  compliance: list("riskified.com bugcrowd.com tenable.com rapid7.com sysdig.com doppel.com adaptivesecurity.com ketch.com datagrail.io tufin.com praetorian.com"),
  crm: list("leadsquared.com"),
  "sales-data-providers": list("cognism.com lusha.com surfe.com leadiq.com leadforensics.com leadfeeder.com snitcher.com usergems.com orangeslice.ai demandbase.com"),
  "sales-execution-and-orchestration": list("showpad.com seismic.com spekit.com chilipiper.com revenuehero.io klue.com hyperbound.ai yoodli.ai xactlycorp.com varicent.com quotapath.com everstage.com dealhub.io bardeen.ai"),
  "ai-first-gtm-agentic-systems": list("qualified.com"),
  "email-marketing": list("braze.com attentive.com getresponse.com insiderone.com validity.com"),
  "marketing-measurement": list("singular.net supermetrics.com"),
  seo: list("yext.com uberall.com apptweak.com"),
  aeo: list("writesonic.com"),
  "paid-ads": list("criteo.com moloco.com taboola.com vistarmedia.com skai.io quantcast.com sojern.com metadata.io"),
  fpa: list("jedox.com insightsoftware.com"),
  "back-office": list(`employmenthero.com pave.com teamtailor.com navan.com hibob.com leapsome.com justworks.com juicebox.ai remote.com spendesk.com payhawk.com
    procurify.com jaggaer.com tropicapp.io vertice.one omnea.co cledara.com findem.ai hireez.com goodtime.io codesignal.com connecteam.com quinyx.com perk.com
    zalaris.com highradius.com upflow.io myob.com campfire.ai light.inc floqast.com blackline.com numeric.io meow.com`),
  integrations: list("celigo.com boomi.com make.com workato.com tray.ai merge.dev kombo.dev nango.dev whalesync.com axway.com nintex.com n8n.io mulesoft.com"),
  contracts: list("docusign.com getaccept.com conga.com ironcladapp.com juro.com tomorro.com summize.com pandadoc.com linksquares.com contractbook.com spotdraft.com signnow.com oneflow.com"),
  training: list("articulate.com skilljar.com 360learning.com learnupon.com absorbai.com sanalabs.com thinkific.com togetherplatform.com docebo.com trainual.com"),
  ecommerce: list(`shipstation.com shopware.com commercetools.com commercelayer.io netohq.com maropost.com bigcommerce.com okendo.io yotpo.com nosto.com aftership.com shippit.com
    shiphawk.com easypost.com shipbob.com loopreturns.com tapcart.com orderediting.com bazaarvoice.com talon.one getrecharge.com`),
  construction: list("propelleraero.com"),
};

/** Right names for tools the crawl met under a page title, a product or an old name. */
export const FOUND_NAMES: Record<string, string> = {
  "elastic.co": "Elastic", "mapbox.com": "Mapbox", "vision33.com": "Vision33", "employmenthero.com": "Employment Hero", "insightsoftware.com": "insightsoftware",
  "rapid7.com": "Rapid7", "myob.com": "MYOB", "paessler.com": "Paessler", "splunk.com": "Splunk", "onecause.com": "OneCause", "ideastatica.com": "IDEA StatiCa",
  "yext.com": "Yext", "perk.com": "Perk", "thinkific.com": "Thinkific", "cgi.com": "CGI", "kolsquare.com": "Kolsquare", "ecoonline.com": "EcoOnline",
  "pacificcommunityventures.org": "Pacific Community Ventures", "tempo.io": "Tempo", "connectwise.com": "ConnectWise", "sproutsocial.com": "Sprout Social",
  "trendmicro.com": "Trend Micro", "insiderone.com": "Insider One", "helpscout.com": "Help Scout", "livechat.com": "LiveChat", "kameleoon.com": "Kameleoon",
  "getrecharge.com": "Recharge", "leadforensics.com": "Lead Forensics", "leadfeeder.com": "Leadfeeder", "localiq.com": "LocaliQ", "blackline.com": "BlackLine",
  "klue.com": "Klue", "outsystems.com": "OutSystems", "suse.com": "SUSE", "smartbear.com": "SmartBear", "allcloud.io": "AllCloud", "cision.com": "Cision",
  "oneclicklca.com": "One Click LCA", "getresponse.com": "GetResponse", "bairesdev.com": "BairesDev", "perforce.com": "Perforce", "textmagic.com": "Textmagic",
  "restaurant365.com": "Restaurant365", "propelleraero.com": "Propeller Aero",
};

/** Second sites of a tool that is tracked under its maker: [site, maker's site]. */
export const FOUND_PRODUCTS: Array<[string, string]> = [["claude.com", "anthropic.com"]];
