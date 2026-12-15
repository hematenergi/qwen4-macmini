# Used by the launcher and local tests. Pass absolute canonical paths.
build_sandbox_profile() {
  local workspace=$1 conf=$2 hostHome=$3 node=$4 llm=$5 harness=$6 value directory parent=""
  local git_info git_dir git_hooks path protected_git=""
  local -a git_paths git_dirs git_markers git_protected
  for value in "$@"; do
    [[ $value == /* && $value != *[[:cntrl:]]* && $value != *\"* && $value != *\\* ]] || return 1
  done
  git_dirs=("$workspace/.git")
  git_markers=("$workspace/.git")
  # Resolve linked worktrees and configured hooks before entering the sandbox.
  if git_info=$(/usr/bin/env -i PATH=/usr/bin:/bin /usr/bin/git -C "$workspace" rev-parse \
      --path-format=absolute --git-dir --git-common-dir --git-path hooks --show-toplevel 2>/dev/null); then
    git_paths=("${(@f)git_info}")
    (( ${#git_paths} == 4 )) || return 1
    git_dirs+=("${git_paths[1]}" "${git_paths[2]}")
    git_markers+=("${git_paths[1]}" "${git_paths[2]}" "${git_paths[4]}/.git")
    git_hooks=${git_paths[3]:A}
    if [[ $git_hooks != /dev/null ]]; then
      if [[ $workspace == "$git_hooks" || $workspace == "$git_hooks"/* ]]; then
        # A checkout can also be the hook directory. Protect hook names without blocking project edits.
        for path in applypatch-msg pre-applypatch post-applypatch pre-commit pre-merge-commit prepare-commit-msg \
            commit-msg post-commit pre-rebase post-checkout post-merge pre-push pre-receive update proc-receive \
            post-receive post-update reference-transaction push-to-checkout pre-auto-gc post-rewrite sendemail-validate fsmonitor-watchman \
            p4-changelist p4-prepare-changelist p4-post-changelist p4-pre-submit post-index-change; do
          git_protected+=("${git_paths[3]%/}/$path")
        done
      else
        git_protected+=("${git_paths[3]}")
      fi
    fi
  fi
  for git_dir in "${git_dirs[@]}"; do
    git_protected+=("$git_dir/hooks" "$git_dir/config" "$git_dir/config.worktree")
  done
  for value in "${git_markers[@]}" "${git_protected[@]}"; do
    for path in "$value" "${value:A}"; do
      [[ $path == /* && $path != *[[:cntrl:]]* && $path != *\"* && $path != *\\* ]] || return 1
    done
  done
  for value in "${git_markers[@]}"; do
    protected_git+="(literal \"$value\") (literal \"${value:A}\") "
  done
  for value in "${git_protected[@]}"; do
    protected_git+="(subpath \"$value\") (subpath \"${value:A}\") "
  done
  # Block replacement of parent directories for protected paths.
  for directory in "$conf/agent" "$harness" "${git_protected[@]}" "${(@)git_protected:A}"; do
    while [[ $directory != / ]]; do
      parent+="(literal \"$directory\") "
      directory=${directory:h}
    done
  done
  print -r -- "(version 1)(allow default)(deny file-write*)
(allow file-write* (subpath \"$workspace\") (subpath \"$conf\") (subpath \"/dev\") (subpath \"/private/var/folders\"))
(deny file-read-data (subpath \"$hostHome\") (subpath \"/Volumes\"))
(allow file-read-data (subpath \"$workspace\") (subpath \"$conf\") (subpath \"$node\") (subpath \"$llm/little-coder\") (subpath \"$llm/browsers\") (subpath \"$harness\"))
(deny file-write* $protected_git (subpath \"$harness\") (subpath \"$llm/little-coder\") (subpath \"$node\")
  (subpath \"$conf/agent/extensions\") (subpath \"$conf/agent/settings.json\") (subpath \"$conf/models.json\"))
(deny file-write-unlink $parent)"
}
