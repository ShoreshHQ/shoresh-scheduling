//! `cargo test` runs the rulebook too: the runner must pass on the repository's cases, and say so
//! when a case is wrong.

use std::fs;
use std::path::Path;
use std::process::Command;

use serde_json::{Value, json};

#[test]
fn the_rulebook_passes() {
    let out = Command::new(env!("CARGO_BIN_EXE_rulebook"))
        .output()
        .expect("run the rulebook");
    let text = String::from_utf8_lossy(&out.stdout);
    let errors = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "{text}\n{errors}");
    assert!(text.contains("0 fail"), "{text}");
}

/// Of a refused camp and a run of a week, each once as recorded and once with a wrong answer, the
/// runner passes the two that are right and names the two that aren't.
#[test]
fn a_wrong_run_case_fails() {
    let cases = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../rulebook/cases/runs.json");
    let book: Value = serde_json::from_str(&fs::read_to_string(cases).unwrap()).unwrap();
    let recorded = |part: &str| {
        let mut all = book["cases"].as_array().unwrap().iter();
        all.find(|c| c.get(part).is_some()).unwrap().clone()
    };
    let (refused, mut built) = (recorded("refused"), recorded("runs"));
    built["runs"].as_array_mut().unwrap().truncate(1);
    let (mut not_refused_so, mut not_built_so) = (refused.clone(), built.clone());
    not_refused_so["id"] = json!("wrong-refusal");
    not_refused_so["refused"]["says"] = json!("other");
    not_built_so["id"] = json!("wrong-week");
    not_built_so["runs"][0]["week"] = json!({});

    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join("wrong-run-case");
    let root = folder.join("cases");
    fs::create_dir_all(&root).unwrap();
    fs::write(folder.join("ported-steps.json"), r#"{ "steps": [] }"#).unwrap();
    let cases = json!({ "cases": [refused, built, not_refused_so, not_built_so] });
    fs::write(root.join("runs.json"), cases.to_string()).unwrap();

    let out = Command::new(env!("CARGO_BIN_EXE_rulebook"))
        .arg(&root)
        .output()
        .expect("run the rulebook");
    let text = String::from_utf8_lossy(&out.stdout);
    let errors = String::from_utf8_lossy(&out.stderr);
    assert!(!out.status.success(), "{text}");
    assert!(text.contains("runs.json: 2 of 4 pass"), "{text}");
    assert!(text.contains("4 cases, 2 pass, 2 fail"), "{text}");
    for id in ["wrong-refusal", "wrong-week"] {
        assert!(errors.contains(&format!("case \"{id}\"")), "{errors}");
    }
}

/// A rulebook folder with nothing in it, or with its week cases gone, is a failure and says so:
/// "all pass" in `core/README.md` never means "none ran".
#[test]
fn an_emptied_rulebook_fails() {
    let cases = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../rulebook");
    let run = |name: &str, fill: &dyn Fn(&Path)| {
        let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join(name);
        let _ = fs::remove_dir_all(&folder);
        let root = folder.join("cases");
        fs::create_dir_all(&root).unwrap();
        fs::copy(
            cases.join("ported-steps.json"),
            folder.join("ported-steps.json"),
        )
        .unwrap();
        fill(&root);
        let out = Command::new(env!("CARGO_BIN_EXE_rulebook"))
            .arg(&root)
            .output()
            .expect("run the rulebook");
        assert!(
            !out.status.success(),
            "{name}: {}",
            String::from_utf8_lossy(&out.stdout)
        );
        String::from_utf8_lossy(&out.stderr).into_owned()
    };
    let errors = run("emptied-rulebook", &|_| {});
    assert!(errors.contains("no ported case ran"), "{errors}");
    // The recorded counts of work are there, and the week cases they belong to are not.
    let errors = run("no-week-cases", &|root| {
        fs::create_dir_all(root.join("week")).unwrap();
        fs::copy(cases.join("cases/work.json"), root.join("work.json")).unwrap();
    });
    assert!(errors.contains("has no week case"), "{errors}");
}
