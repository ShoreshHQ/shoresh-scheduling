/**
 * The prompt the "Connect your AI" card copies (API-1.15, API-1.16): written for the AI, which
 * does the whole setup; the person only signs in in their browser. It names this camp's
 * Salesforce by its My Domain host and nothing else: never a sign-in link, code or token.
 */

// The connector is the package's Connector static resource (API-1.15): the AI downloads it
// from the camp's own Salesforce with the person's own sign-in. Nothing comes from GitHub.
/**
 * Salesforce lets only admins sign in with the command line until an admin installs its app
 * (API-1.169): the person is told so, with the admin's clicks (the connector says the same).
 */
export const APP_NOT_INSTALLED =
  "Your Salesforce lets only its admins connect an AI until an admin allows it. Ask your Salesforce admin to connect their own AI to Shoresh once, then click Setup, Connected Apps OAuth Usage, Salesforce CLI, Install, Install.";

/**
 * This org's My Domain host from the page's own host (Lightning pages are served from
 * <name>.lightning.force.com; the sign-in host is <name>.my.salesforce.com, sandboxes and scratch
 * orgs included). null for any other host.
 */
export function myDomainHost(pageHost) {
  const m =
    /^([a-z0-9-]+(\.[a-z0-9-]+)?)\.(lightning\.force|my\.salesforce)\.com$/i.exec(
      pageHost || ""
    );
  return m ? `${m[1].toLowerCase()}.my.salesforce.com` : null;
}

/**
 * namespace: the package's namespace as this page has it (c/schema NAMESPACE_PREFIX without
 * its "__"), so the AI downloads only the package's own connector (API-1.170); none (the
 * unpackaged build), only the org's own unpackaged one. Either way one record at most, never
 * another package's of that name.
 */
export function connectPrompt(host, namespace = "") {
  const server = "<your home folder>/.shoresh/connect/connector.js";
  const ours = /^\w+$/.test(namespace)
    ? `NamespacePrefix = '${namespace}'`
    : "NamespacePrefix = null";
  return `Please connect me to Shoresh, my camp's scheduling app in Salesforce, so you can read and change our camp's schedules for me. Please do the setup yourself by running the commands below on this computer. I will only click in my web browser when Salesforce asks me to sign in.

My camp's Salesforce: ${host}

If you are ChatGPT in Chat mode, stop and tell me: "Switch ChatGPT to Work mode, then paste the same message again."
If you can't run commands on this computer, stop and tell me: "I can't set this up from here. In Shoresh's Settings, use the Claude desktop button instead, or paste the same message into ChatGPT's Work mode, Claude Code or Cursor."
Never use sudo or ask for my computer's password; if a step needs that, use the message for that step instead.

1. Run: node --version
   If Node.js is missing or older than version 20, stop and tell me: "Your computer needs Node.js first. Install the LTS version from https://nodejs.org, then paste the same message to me again."

2. Run: sf --version
   If the Salesforce command line is missing, install it: npm install --global @salesforce/cli
   If that fails, stop and tell me: "Your computer needs the Salesforce command line. Install it from https://developer.salesforce.com/tools/salesforcecli, then paste the same message to me again."
   On Linux only, run: secret-tool --version
   If it is missing, stop and tell me: "Your computer needs its keyring tool first, so your Salesforce sign-in is kept in your computer's keyring and not in a file. Install the libsecret-tools package (on Fedora: libsecret), then paste the same message to me again."

3. Tell me: "A Salesforce page will open in your browser. Sign in as you usually do, then click Allow."
   Then run: sf org login web --instance-url https://${host} --alias shoresh
   Wait for it to finish. The Salesforce command line keeps the sign-in; you don't need to read, copy or save anything from it.
   If it says OAUTH_APPROVAL_ERROR_GENERIC or that the app must be installed into the org, stop and tell me: "${APP_NOT_INSTALLED} Then paste the same message to me again."

4. Get Shoresh's connector from my camp's Salesforce:
   Run: sf data query --target-org shoresh --json --query "SELECT Id FROM StaticResource WHERE Name = 'Connector' AND ${ours}"
   If it finds nothing, stop and tell me: "Your camp's Salesforce doesn't have Shoresh's connector yet. Ask your Salesforce admin to update Shoresh."
   Make the folder <your home folder>/.shoresh/connect, then run: sf api request rest <the record's attributes.url>/Body --target-org shoresh --stream-to-file <your home folder>/.shoresh/connect.zip
   Unzip it into that folder, replacing what is there: unzip -o <your home folder>/.shoresh/connect.zip -d <your home folder>/.shoresh/connect
   On Windows, unzip it with: powershell -NoProfile -Command "Expand-Archive -Force -Path '<your home folder>/.shoresh/connect.zip' -DestinationPath '<your home folder>/.shoresh/connect'"

5. Test it: node ${server} check --org shoresh
   It prints one sentence. Tell me that sentence, in plain words.
   If it says I'm not signed in, do step 3 again once.
   If it says I need a permission set, tell me to ask my Salesforce admin for the "Shoresh Scheduler" permission set.

6. Add Shoresh to the AI app you are running in, as a local MCP server named "shoresh" whose command is node (its full path, from "which node", or "where node" on Windows) with the arguments: ${server} --org shoresh
   - Claude Code: run: claude mcp add --scope user shoresh -- node ${server} --org shoresh
   - Cursor: in ~/.cursor/mcp.json, under "mcpServers": "shoresh": {"command": "<full path of node>", "args": ["${server}", "--org", "shoresh"]}
   - ChatGPT's Work mode (Codex): in <your home folder>/.codex/config.toml (on Windows, <your home folder> is %USERPROFILE%), add these two tables, or replace only the [mcp_servers.shoresh] and [mcp_servers.shoresh.env] tables if they are there:
     [mcp_servers.shoresh]
     command = "<full path of node>"
     args = ["${server}", "--org", "shoresh"]
     tool_timeout_sec = 300
     [mcp_servers.shoresh.env]
     PATH = "<the folder node is in>:<the folder sf is in>:/usr/bin:/bin:/usr/sbin:/sbin"
     ChatGPT starts Shoresh with a bare PATH, and Shoresh runs sf, so PATH needs both folders (sf's from "which sf", or "where sf" on Windows). On Windows, separate the folders with ";" and end with this computer's own PATH instead of those system folders. In config.toml a backslash inside "..." makes the whole file unreadable, so change every backslash in command and PATH to "/" (C:\\Program Files\\nodejs becomes C:/Program Files/nodejs).
     Then, in <your home folder>/.codex/AGENTS.md (make it if it isn't there), put this section at the end, or replace the section from "<!-- Shoresh: start -->" to "<!-- Shoresh: end -->" if it is there. Never change the rest of that file.
     <!-- Shoresh: start -->
     ## Shoresh, our camp's scheduling app
     Questions about the camp, its seasons, schedules, setup, campers and electives are answered with the Shoresh tools (start with \`list_seasons\` or \`read_camp_words\`). Never search files, folders, the web or other apps for them: the camp's schedule lives in its Salesforce, and only Shoresh reads it. Follow the rules Shoresh's connector sends at startup.
     <!-- Shoresh: end -->
   - Any other app: its own way of adding a local MCP server.
   Write <your home folder> and every path out in full, with forward slashes (on Windows too). Keep everything already in a settings file, and check it is still valid JSON (TOML for config.toml) afterwards.
   If this app can't add a local MCP server, tell me: "This AI app can't run Shoresh's connector yet. ChatGPT's Work mode, Claude Code and Cursor can, and Claude's desktop app can with the Claude desktop button in Shoresh's Settings."

7. Finish with one plain sentence: whether Shoresh is connected, and that I should restart this AI app once so Shoresh shows up.`;
}
