---
name: daily-research-brief
description: Produce a short daily research brief on a given topic, summarizing recent developments.
imports:
  - browser-research
required_tools:
  - search
  - fetch_page
execution_mode: supervised
approval:
  requireApprovalForNetwork: false
  requireApprovalForFileWrite: true
output_contract: A single text artifact named "daily-brief-<topic>.md" containing a 3-5 bullet summary with source links.
---

# Daily Research Brief

1. Take the agent's `goal` as the research topic.
2. Search for the most recent news, blog posts, and discussions about the topic
   (use the `browser-research` skill for fetching and reading pages).
3. Summarize the 3-5 most important developments as bullet points, each with
   a one-line takeaway and a source link.
4. Produce a text artifact named `daily-brief-<topic>.md` containing the
   summary, matching the `output_contract` above.
5. Mark the agent complete with a short summary describing what was found.
