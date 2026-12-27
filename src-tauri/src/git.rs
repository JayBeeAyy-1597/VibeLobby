use crate::{blocking, directory, Reply};
use serde::Serialize;
use std::{
    fs,
    path::Path,
    process::{Command, Output},
    sync::Mutex,
};

const BUS: &str = ".agent-bus.md";

static COMMIT: Mutex<()> = Mutex::new(());

#[derive(Serialize)]
pub(crate) struct Summary {
    pub branch: String,
    pub changes: Vec<String>,
}

fn run(root: &Path, args: &[&str]) -> Reply<Output> {
    let mut cmd = Command::new("git");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd.current_dir(root)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        .args(args)
        .output()
        .map_err(|e| format!("Cannot run git: {e}"))
}

fn git(root: &Path, args: &[&str]) -> Reply<String> {
    let result = run(root, args)?;
    if !result.status.success() {
        // Remote URLs and credential helper output can contain secrets.
        if args[0] == "push" {
            return Err("Commit saved locally. Push failed. Check access and remote history before retrying git push.".into());
        }
        let stderr = String::from_utf8_lossy(&result.stderr);
        return Err(stderr
            .lines()
            .next()
            .unwrap_or("Git command failed")
            .to_owned());
    }
    Ok(String::from_utf8_lossy(&result.stdout)
        .trim_end_matches(['\r', '\n'])
        .to_owned())
}

fn summary(root: &Path) -> Reply<Summary> {
    if !git(root, &["rev-parse", "--show-prefix"])?.is_empty() {
        return Err("Select the repository root".into());
    }
    let changes = git(root, &["status", "--short", "--untracked-files=all"])?;
    let branch = git(root, &["branch", "--show-current"])?;
    Ok(Summary {
        branch,
        changes: changes.lines().map(str::to_owned).collect(),
    })
}

/// Add the shared notes file to the repository's local exclude list so the
/// room bus never shows up in `git status` or gets swept into a push.
#[tauri::command]
pub(crate) async fn exclude_bus(root: String) -> Reply<bool> {
    blocking(move || {
        let root = directory(root)?;
        let git = root.join(".git");
        if !git.is_dir() {
            return Ok(false);
        }
        let info = git.join("info");
        fs::create_dir_all(&info).map_err(|e| e.to_string())?;
        let path = info.join("exclude");
        let existing = match fs::read_to_string(&path) {
            Ok(text) => text,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
            Err(e) => return Err(e.to_string()),
        };
        if existing.lines().any(|line| line.trim() == BUS) {
            return Ok(true);
        }
        let mut next = existing;
        if !next.is_empty() && !next.ends_with('\n') {
            next.push('\n');
        }
        next.push_str(BUS);
        next.push('\n');
        fs::write(&path, next).map_err(|e| e.to_string())?;
        Ok(true)
    })
    .await
}

/// Accept `https://github.com/owner/repo(.git)`, `git@github.com:owner/repo(.git)`
/// or `owner/repo` and return the https clone URL plus the folder name.
fn github_url(raw: &str) -> Reply<(String, String)> {
    let trimmed = raw.trim().trim_end_matches('/');
    let trimmed = trimmed.strip_suffix(".git").unwrap_or(trimmed);
    let rest = trimmed
        .strip_prefix("https://github.com/")
        .or_else(|| trimmed.strip_prefix("http://github.com/"))
        .or_else(|| trimmed.strip_prefix("git@github.com:"))
        .unwrap_or(trimmed);
    let mut parts = rest.split('/');
    let (owner, repo) = match (parts.next(), parts.next(), parts.next()) {
        (Some(owner), Some(repo), None) => (owner, repo),
        _ => return Err("Use a GitHub repository address like https://github.com/owner/repo".into()),
    };
    let valid = |value: &str| {
        !value.is_empty()
            && value.len() <= 100
            && !value.starts_with('.')
            && value
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    };
    if !valid(owner) || !valid(repo) {
        return Err("Use a GitHub repository address like https://github.com/owner/repo".into());
    }
    Ok((format!("https://github.com/{owner}/{repo}.git"), repo.to_owned()))
}

fn clone_hint(line: &str) -> String {
    let lower = line.to_ascii_lowercase();
    if lower.contains("not found") || lower.contains("does not exist") || lower.contains("404") {
        "Repository not found. Check the address, or sign in for private repositories.".into()
    } else if lower.contains("authentication")
        || lower.contains("username")
        || lower.contains("permission denied")
    {
        "GitHub asked for a sign-in. Sign in on this computer, or check that this account can read the repository.".into()
    } else {
        format!("Clone failed. {}", line.trim())
    }
}

/// Clone a GitHub repository into `parent/<repo>` and return the new folder.
#[tauri::command]
pub(crate) async fn github_clone(url: String, parent: String) -> Reply<String> {
    blocking(move || {
        let (remote, name) = github_url(&url)?;
        let parent_dir = directory(parent)?;
        let dest = parent_dir.join(&name);
        if dest.exists() {
            return Err(format!(
                "A folder named {name} already exists there. Choose another folder, or open it locally with Browse."
            ));
        }
        let mut cmd = Command::new("git");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        let dest_arg = dest.to_string_lossy().into_owned();
        let out = cmd
            .current_dir(&parent_dir)
            .env("GIT_TERMINAL_PROMPT", "0")
            .args(["clone", "--", &remote, &dest_arg])
            .output()
            .map_err(|e| format!("Cannot run git: {e}"))?;
        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr);
            let line = stderr
                .lines()
                .map(str::trim)
                .find(|line| line.starts_with("fatal:") || line.starts_with("error:") || !line.is_empty())
                .unwrap_or("git clone failed");
            return Err(clone_hint(line));
        }
        Ok(dest_arg)
    })
    .await
}

#[tauri::command]
pub(crate) async fn git_status_summary(root: String) -> Reply<Summary> {
    blocking(move || summary(&directory(root)?)).await
}

#[tauri::command]
pub(crate) async fn git_commit_push(root: String, message: String) -> Reply<String> {
    blocking(move || {
        let _guard = COMMIT
            .try_lock()
            .map_err(|_| "A commit is already in progress")?;
        let root = directory(root)?;
        if message.trim().is_empty() {
            return Err("Enter a commit message".into());
        }
        let Summary { branch, changes } = summary(&root)?;
        if branch.is_empty() {
            return Err("Detached HEAD. Switch to a branch first.".into());
        }
        if changes.is_empty() {
            return Err("Nothing to commit".into());
        }
        let remotes = git(&root, &["remote"])?;
        let names: Vec<_> = remotes.lines().collect();
        if names.is_empty() {
            return Err("No remote configured".into());
        }
        let configured = git(
            &root,
            &["config", "--get", &format!("branch.{branch}.remote")],
        )
        .unwrap_or_default();
        let remote = if names.contains(&configured.as_str()) {
            &configured
        } else if names.contains(&"origin") {
            "origin"
        } else if names.len() == 1 {
            names[0]
        } else {
            return Err("Set a branch remote before pushing".into());
        };
        git(&root, &["add", "-A", "--", "."])?;
        match run(&root, &["diff", "--cached", "--quiet"])?.status.code() {
            Some(0) => return Err("Nothing to commit".into()),
            Some(1) => (),
            _ => return Err("Cannot inspect staged changes".into()),
        }
        git(&root, &["commit", "-m", &message])?;
        let sha = git(&root, &["rev-parse", "HEAD"])?;
        git(
            &root,
            &["push", "--", remote, &format!("{sha}:refs/heads/{branch}")],
        )?;
        Ok(sha)
    })
    .await
}

#[cfg(test)]
mod clone_tests {
    use super::{clone_hint, github_url};

    #[test]
    fn github_addresses_are_normalized() {
        let (url, name) = github_url("https://github.com/Aaron/YAP.git/").unwrap();
        assert_eq!(url, "https://github.com/Aaron/YAP.git");
        assert_eq!(name, "YAP");
        assert_eq!(github_url("owner/repo").unwrap().0, "https://github.com/owner/repo.git");
        assert_eq!(github_url("git@github.com:owner/repo.git").unwrap().1, "repo");
        assert!(github_url("https://gitlab.com/owner/repo").is_err());
        assert!(github_url("https://github.com/onlyowner").is_err());
        assert!(github_url("https://github.com/../evil").is_err());
        assert!(github_url("").is_err());
    }

    #[test]
    fn clone_errors_are_friendly() {
        assert!(clone_hint("fatal: repository 'x' not found").contains("Repository not found"));
        assert!(clone_hint("fatal: Authentication failed").contains("sign-in"));
        assert!(clone_hint("fatal: something else").starts_with("Clone failed."));
    }
}
