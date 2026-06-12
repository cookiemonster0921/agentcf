---
name: browser-research
description: Fetch and read web pages to gather information for a research task.
required_tools:
  - search
  - fetch_page
execution_mode: autonomous
approval:
  allowFileWrite: false
  requireApprovalForNetwork: false
output_contract: No artifact — returns findings as ToolSucceeded events for the calling skill to summarize.
---

# Browser Research

1. Use the `search` tool to find pages relevant to the current goal.
2. Use `fetch_page` to read the most promising results (prefer primary
   sources over aggregators).
3. Record key facts, quotes, and source URLs as you go — each tool call is
   already visible in the agent's event log, so no separate notes file is
   needed.
4. This skill does not produce its own artifact or complete the agent; it is
   meant to be imported by other skills (e.g. `daily-research-brief`) that
   consume its findings.
