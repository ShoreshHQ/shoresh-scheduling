/** The by-hand connector check once saved into, and emptied, the person's own Downloads. */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { command } = require("../e2e-connect-cli");
const { TO } = require("../build-connect");

const HEADERS = "HTTP/1.1 200\ncontent-type: application/json\n\n";

it("a file a command makes lands in the check's folder, and Downloads is left alone", () => {
  const at = fs.mkdtempSync(path.join(os.tmpdir(), "e2e-cli-"));
  try {
    const [bin, folder, downloads] = ["bin", "made", "home/Downloads"].map(
      (name) => {
        fs.mkdirSync(path.join(at, name), { recursive: true });
        return path.join(at, name);
      }
    );
    fs.writeFileSync(path.join(downloads, "mine.pdf"), "the person's own");
    // Salesforce's command line, answering as an org with one empty season.
    const setup = {
      setup: { season: { Name: "Summer 2027" }, labels: [], groups: [] }
    };
    fs.writeFileSync(
      path.join(bin, "sf"),
      `#!${process.execPath}
const where = process.argv.join(" ").includes("/services/data/");
process.stdout.write(${JSON.stringify(HEADERS)} + (where ? '{"records":[]}' : ${JSON.stringify(JSON.stringify(setup))}));
`,
      { mode: 0o755 }
    );
    const said = command(
      TO,
      folder,
      ["download_setup", "--list", "groups", "--org", "nobody"],
      {
        env: {
          PATH: `${bin}${path.delimiter}${process.env.PATH}`,
          HOME: path.join(at, "home"),
          USERPROFILE: path.join(at, "home")
        },
        timeout: 20000
      }
    );
    expect(said).toMatchObject({ code: 0 });
    expect(fs.readdirSync(folder)).toHaveLength(1);
    expect(fs.readdirSync(downloads)).toEqual(["mine.pdf"]);
  } finally {
    fs.rmSync(at, { recursive: true, force: true });
  }
});
