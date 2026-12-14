# Used by the launcher and local tests. Pass absolute canonical paths.
build_sandbox_profile() {
  local workspace=$1 conf=$2 hostHome=$3 node=$4 llm=$5 harness=$6 value directory parent=""
  for value in "$@"; do
    [[ $value == /* && $value != *[[:cntrl:]]* && $value != *\"* && $value != *\\* ]] || return 1
  done
  # Block replacement of parent directories for a checkout-hosted harness.
  for directory in "$conf/agent" "$harness"; do
    while [[ $directory != / ]]; do
      parent+="(literal \"$directory\") "
      directory=${directory:h}
    done
  done
  print -r -- "(version 1)(allow default)(deny file-write*)
(allow file-write* (subpath \"$workspace\") (subpath \"$conf\") (subpath \"/dev\") (subpath \"/private/var/folders\"))
(deny file-read-data (subpath \"$hostHome\") (subpath \"/Volumes\"))
(allow file-read-data (subpath \"$workspace\") (subpath \"$conf\") (subpath \"$node\") (subpath \"$llm/little-coder\") (subpath \"$llm/browsers\") (subpath \"$harness\"))
(deny file-write* (subpath \"$harness\") (subpath \"$llm/little-coder\") (subpath \"$node\")
  (subpath \"$conf/agent/extensions\") (subpath \"$conf/agent/settings.json\") (subpath \"$conf/models.json\"))
(deny file-write-unlink $parent)"
}
