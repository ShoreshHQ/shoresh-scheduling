import { createElement } from "lwc";
import ConnectAi from "c/connectAi";
import { NAMESPACE_PREFIX } from "c/schema";
import { APP_NOT_INSTALLED, connectPrompt, myDomainHost } from "../prompt";
import { flush } from "test-support/flush";

const HOST = "maple-grove.my.salesforce.com";
const SERVER = "<your home folder>/.shoresh/connect/connector.js";
// The prompt this page copies: the package's (namespaced) or the unpackaged build's (API-1.170).
const PACKAGED = NAMESPACE_PREFIX.replace(/__$/, "");

function mount(pageHost) {
  delete window.location;
  window.location = { hostname: pageHost };
  const element = createElement("c-connect-ai", {
    is: ConnectAi
  });
  document.body.appendChild(element);
  return element;
}

const realLocation = window.location;

describe("Connect your AI", () => {
  afterEach(() => {
    while (document.body.firstChild) document.body.firstChild.remove();
    window.location = realLocation;
  });

  // API-1.16
  it("namesTheCampByHostOnly: the camp's Salesforce is its My Domain host, from the page's own host", () => {
    expect(myDomainHost("maple-grove.lightning.force.com")).toBe(HOST);
    expect(myDomainHost("Maple-Grove.my.salesforce.com")).toBe(HOST);
    expect(myDomainHost("camp--uat.sandbox.lightning.force.com")).toBe(
      "camp--uat.sandbox.my.salesforce.com"
    );
    expect(
      myDomainHost("fun-java-9274-dev-ed.scratch.lightning.force.com")
    ).toBe("fun-java-9274-dev-ed.scratch.my.salesforce.com");
    expect(myDomainHost("evil.example.com")).toBeNull();
    expect(myDomainHost("a.b.c.lightning.force.com")).toBeNull();
    expect(myDomainHost("")).toBeNull();
  });

  // API-1.16
  it("neverASignInLinkOrToken: the prompt holds the host and no sign-in link, code or token", () => {
    const prompt = connectPrompt(HOST);
    expect(prompt).toContain(`--instance-url https://${HOST} `);
    const links = prompt.match(/https?:\/\/[^\s"]+/g);
    expect(links).toEqual([
      "https://nodejs.org,",
      "https://developer.salesforce.com/tools/salesforcecli,",
      `https://${HOST}`
    ]);
    expect(prompt).not.toMatch(/github|npx|npmjs/i); // the connector comes only from the camp's Salesforce
    expect(prompt).not.toMatch(
      /frontdoor|sid=|access_token|refresh_token|session|password=|pw=|00D[A-Za-z0-9]{12}|![A-Za-z0-9._]{20,}/i
    );
  });

  // API-1.15
  it("oneCopiedPromptDoesTheSetup: install, sign in in the browser, register, then a test read told in one sentence", () => {
    const prompt = connectPrompt(HOST);
    const steps = [
      "node --version",
      "sf --version",
      `sf org login web --instance-url https://${HOST} --alias shoresh`,
      "StaticResource WHERE Name = 'Connector'",
      "/Body --target-org shoresh --stream-to-file <your home folder>/.shoresh/connect.zip",
      "unzip -o <your home folder>/.shoresh/connect.zip -d <your home folder>/.shoresh/connect",
      `node ${SERVER} check --org shoresh`,
      `claude mcp add --scope user shoresh -- node ${SERVER} --org shoresh`,
      "Finish with one plain sentence"
    ].map((s) => prompt.indexOf(s));
    expect(steps.every((i) => i > 0)).toBe(true);
    expect([...steps].sort((a, b) => a - b)).toEqual(steps);
    // What to tell the person when something is missing, in plain words.
    expect(prompt).toContain("Your computer needs Node.js first.");
    expect(prompt).toContain(
      "Your computer needs the Salesforce command line."
    );
    expect(prompt).toContain("permission set");
    expect(prompt).toContain("can't run Shoresh's connector yet");
    expect(prompt).toContain("Never use sudo");
    // What the AI says to the person is plain: no jargon in any "tell me" sentence.
    const toldThePerson = [...prompt.matchAll(/[Tt]ell me: "([^"]+)"/g)].map(
      (m) => m[1]
    );
    expect(toldThePerson.length).toBeGreaterThanOrEqual(6);
    for (const said of toldThePerson) {
      expect(said).not.toMatch(
        /resource|payload|entity|endpoint|sobject|MCP|query|alias/i
      );
    }
  });

  // API-1.15
  it("setsUpChatGptWorkMode: Codex's config.toml gets Shoresh's own two tables, and its AGENTS.md a marked Shoresh section", () => {
    const prompt = connectPrompt(HOST);
    const step = prompt.slice(
      prompt.indexOf("6. Add Shoresh"),
      prompt.indexOf("7. Finish")
    );
    const codex = step.slice(
      step.indexOf("- ChatGPT's Work mode (Codex):"),
      step.indexOf("- Any other app:")
    );
    expect(codex.length).toBeGreaterThan(0);
    // Codex's own settings file, on Windows too.
    expect(codex).toContain("in <your home folder>/.codex/config.toml");
    // On Windows the same <your home folder>, written with forward slashes like every path.
    expect(codex).toContain(
      "(on Windows, <your home folder> is %USERPROFILE%)"
    );
    expect(codex).not.toMatch(/%USERPROFILE%\\/);
    expect(codex).toContain(
      "in <your home folder>/.codex/AGENTS.md (make it if it isn't there)"
    );
    // Shoresh's tables only: the rest of the file is kept, and it is still TOML afterwards.
    expect(codex).toContain(
      "replace only the [mcp_servers.shoresh] and [mcp_servers.shoresh.env] tables if they are there"
    );
    expect(step).toContain("Keep everything already in a settings file");
    expect(step).toContain("valid JSON (TOML for config.toml)");
    // The server: node's full path, the connector, this camp's sign-in.
    const table = codex
      .split("[mcp_servers.shoresh]\n")[1]
      .split("[mcp_servers.shoresh.env]")[0]
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    expect(table).toEqual([
      'command = "<full path of node>"',
      `args = ["${SERVER}", "--org", "shoresh"]`,
      // Past the connector's own 3-minute limit on a Salesforce request (API-1.168).
      "tool_timeout_sec = 300"
    ]);
    // ChatGPT starts it with a bare PATH, and the connector runs sf: both folders on it.
    expect(codex).toContain(
      'PATH = "<the folder node is in>:<the folder sf is in>:/usr/bin:/bin:/usr/sbin:/sbin"'
    );
    expect(codex).toContain('"which sf", or "where sf" on Windows');
    // Windows' own PATH and "where node" are full of backslashes; inside a "..." TOML string they
    // make the whole config.toml unreadable (all of ChatGPT's settings, not only Shoresh's). Every
    // one becomes "/". Not '...' literal strings: those break on a folder like C:/Users/O'Brien.
    expect(codex).toContain(
      'In config.toml a backslash inside "..." makes the whole file unreadable, so change every backslash in command and PATH to "/"'
    );
    expect(codex).toContain("C:/Program Files/nodejs).");
    expect(codex).toContain(
      'On Windows, separate the folders with ";" and end with this computer\'s own PATH'
    );
    // The guide goes in Codex's own AGENTS.md (Work mode starts each chat in a new folder): a
    // marked section at the end, replaced if there, never the rest of the file.
    expect(codex).toContain(
      'in <your home folder>/.codex/AGENTS.md (make it if it isn\'t there), put this section at the end, or replace the section from "<!-- Shoresh: start -->" to "<!-- Shoresh: end -->" if it is there. Never change the rest of that file.'
    );
    const section = codex
      .split("Never change the rest of that file.")[1]
      .trim()
      .split("\n")
      .map((l) => l.trim());
    expect(section[0]).toBe("<!-- Shoresh: start -->");
    expect(section[section.length - 1]).toBe("<!-- Shoresh: end -->");
    // Its words are the shipped AGENTS.md's (connect/skill/camp-scheduling), less the folder lines.
    const shipped = require("fs")
      .readFileSync(
        require("path").join(
          __dirname,
          "../../../../../../connect/skill/camp-scheduling/AGENTS.md"
        ),
        "utf8"
      )
      .split("\n\n")
      .find((p) => p.startsWith("Questions about the camp"))
      .replace(/\s+/g, " ")
      .trim();
    expect(section.join(" ")).toContain(shipped);
    expect(section.join(" ")).not.toMatch(/this folder/i);
    // Nothing for the person to keep or paste: no link, code or token (API-1.16).
    expect(codex).not.toMatch(/https?:|token|bearer|api[_ ]?key|secret/i);
  });

  // API-1.15
  it("sendsChatModeToWorkMode: ChatGPT's Chat mode can't run commands, so the person is told to switch", () => {
    const prompt = connectPrompt(HOST);
    const chat = prompt.indexOf(
      'If you are ChatGPT in Chat mode, stop and tell me: "Switch ChatGPT to Work mode, then paste the same message again."'
    );
    expect(chat).toBeGreaterThan(0);
    expect(chat).toBeLessThan(prompt.indexOf("1. Run: node --version"));
    expect(prompt).toContain(
      "paste the same message into ChatGPT's Work mode, Claude Code or Cursor."
    );
    expect(prompt).toContain(
      "This AI app can't run Shoresh's connector yet. ChatGPT's Work mode, Claude Code and Cursor can"
    );
  });

  // API-1.170
  it("downloadsOnlyItsOwnConnector: the package's page asks for the package's copy (namespace HereComesThe), the unpackaged build for the org's own; never another of that name", () => {
    const query = (prompt) =>
      /--query "([^"]+)"/.exec(
        prompt.split("4. Get Shoresh's connector")[1]
      )[1];
    expect(query(connectPrompt(HOST, "HereComesThe"))).toBe(
      "SELECT Id FROM StaticResource WHERE Name = 'Connector' AND NamespacePrefix = 'HereComesThe'"
    );
    expect(query(connectPrompt(HOST))).toBe(
      "SELECT Id FROM StaticResource WHERE Name = 'Connector' AND NamespacePrefix = null"
    );
    // One record at most either way: no "more than one" to sort out.
    expect(connectPrompt(HOST, "HereComesThe")).not.toMatch(/more than one/);
    // The namespace is the page's own, as Salesforce names its schema there: in the namespaced
    // run, the package's, sfdx-project.json's.
    const { namespace } = require("../../../../../../sfdx-project.json");
    expect(["", namespace]).toContain(PACKAGED);
    expect(query(connectPrompt(HOST, PACKAGED))).toBe(
      `SELECT Id FROM StaticResource WHERE Name = 'Connector' AND NamespacePrefix = ${PACKAGED ? `'${namespace}'` : "null"}`
    );
  });

  // API-1.169
  it("saysWhenOnlyAdminsMaySignIn: Salesforce refusing a person who isn't an admin is told in camp words, with the admin's clicks", () => {
    const prompt = connectPrompt(HOST);
    const step = prompt.indexOf(
      "If it says OAUTH_APPROVAL_ERROR_GENERIC or that the app must be installed into the org, stop and tell me:"
    );
    expect(step).toBeGreaterThan(prompt.indexOf("sf org login web"));
    expect(step).toBeLessThan(prompt.indexOf("4. Get Shoresh's connector"));
    expect(prompt).toContain(
      `"${APP_NOT_INSTALLED} Then paste the same message to me again."`
    );
    expect(APP_NOT_INSTALLED).toContain(
      "Setup, Connected Apps OAuth Usage, Salesforce CLI, Install, Install"
    );
  });

  // API-1.15
  it("worksOnMacWindowsAndLinux: Windows unzips with PowerShell, Linux keeps the sign-in in its keyring", () => {
    const prompt = connectPrompt(HOST);
    expect(prompt).not.toMatch(
      /works on a Mac|stop and tell me: "Shoresh's connector/
    );
    const unzip = prompt.indexOf("unzip -o");
    // PowerShell's own unzip: Claude Code on Windows runs commands in Git Bash, whose tar
    // can't open a zip file.
    const tar = prompt.indexOf(
      `powershell -NoProfile -Command "Expand-Archive -Force -Path '<your home folder>/.shoresh/connect.zip' -DestinationPath '<your home folder>/.shoresh/connect'"`
    );
    expect(tar).toBeGreaterThan(unzip);
    expect(tar).toBeLessThan(prompt.indexOf(`node ${SERVER} check`));
    // The keyring tool before the sign-in, so the sign-in never lands in a file.
    const keyring = prompt.indexOf("On Linux only, run: secret-tool --version");
    expect(keyring).toBeGreaterThan(0);
    expect(keyring).toBeLessThan(prompt.indexOf("sf org login web"));
    expect(prompt).toContain("Your computer needs its keyring tool first");
    expect(prompt).toContain('"where node" on Windows');
    expect(prompt).toContain("with forward slashes (on Windows too)");
  });

  // API-1.15
  it("copiesThePromptWithOneButton", async () => {
    const writeText = jest.fn().mockResolvedValue();
    Object.assign(navigator, { clipboard: { writeText } });
    const element = mount("maple-grove.lightning.force.com");
    await flush();
    const button = element.shadowRoot.querySelector('[data-id="copy-prompt"]');
    expect(button.label).toBe("Copy prompt for your AI");
    expect(element.shadowRoot.querySelector(".rail-title").textContent).toBe(
      "Connect your AI"
    );
    button.click();
    await flush();
    expect(writeText).toHaveBeenCalledWith(connectPrompt(HOST, PACKAGED));
    expect(button.label).toBe("Copied");
    expect(
      element.shadowRoot.querySelector('[role="status"]').textContent
    ).toBe("Copied. Paste it into your AI app.");
    await expect(element).toBeAccessible();
  });

  it("shows the prompt to copy by hand when copying isn't allowed", async () => {
    Object.assign(navigator, {
      clipboard: { writeText: jest.fn().mockRejectedValue(new Error("no")) }
    });
    const element = mount("maple-grove.lightning.force.com");
    await flush();
    element.shadowRoot.querySelector('[data-id="copy-prompt"]').click();
    await flush();
    const text = element.shadowRoot.querySelector('[data-id="prompt-text"]');
    expect(text.textContent).toBe(connectPrompt(HOST, PACKAGED));
    expect(
      element.shadowRoot.querySelector('[role="status"]').textContent
    ).toBe("Couldn't copy. The prompt is below.");
    await expect(element).toBeAccessible();
  });

  // API-1.17
  it("offersTheExtensionFromTheCampsSalesforce: Claude desktop downloads Shoresh.mcpb, the package's own static resource", async () => {
    const element = mount("maple-grove.lightning.force.com");
    await flush();
    const link = element.shadowRoot.querySelector(
      '[data-id="download-extension"]'
    );
    expect(link.getAttribute("download")).toBe("Shoresh.mcpb");
    expect(link.getAttribute("href")).toMatch(/Connector$/);
    expect(link.textContent.trim()).toBe("Claude desktop");
    link.click();
    await flush();
    expect(
      element.shadowRoot.querySelector('[role="status"]').textContent
    ).toBe("Downloaded. Open Shoresh.mcpb.");
    await expect(element).toBeAccessible();
  });

  // API-1.162
  it("theAdminSetsHowLongAnAiStaysSignedIn: the Salesforce admin's clicks for the CLI app's Refresh Token Policy", async () => {
    const element = mount("maple-grove.lightning.force.com");
    await flush();
    const row = element.shadowRoot.querySelector('[data-id="ai-sign-in"]');
    expect(row.querySelector(".sign-in-title").textContent.trim()).toBe(
      "AI sign-in"
    );
    expect(row.querySelector(".who").textContent.trim()).toBe(
      "Salesforce admin"
    );
    expect(
      [...row.querySelectorAll("[data-path]")].map((path) =>
        [...path.querySelectorAll("[data-click]")].map((c) =>
          c.textContent.trim()
        )
      )
    ).toEqual([
      [
        "Setup",
        "Connected Apps OAuth Usage",
        "Salesforce CLI",
        "Install",
        "Install"
      ],
      ["Edit Policies", "Refresh Token Policy", "Save"]
    ]);
    // Read aloud as "then" between clicks; the drawn chevron is hidden from screen readers.
    expect(row.querySelectorAll(".slds-assistive-text")).toHaveLength(6);
    await expect(element).toBeAccessible();
  });

  it("shows nothing on a page whose host isn't a Salesforce one", async () => {
    const element = mount("localhost");
    await flush();
    expect(
      element.shadowRoot.querySelector('[data-id="connect-ai"]')
    ).toBeNull();
  });
});
