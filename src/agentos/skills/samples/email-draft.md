---
name: email-draft
description: Draft an email based on the agent's goal and produce it as a text artifact for human review.
required_tools:
  - none
execution_mode: manual
approval:
  allowNetwork: false
  requireApprovalForFileWrite: true
output_contract: A text artifact named "email-draft.txt" containing a subject line and body. Never sent automatically.
---

# Email Draft

1. Read the agent's `goal` to understand the purpose, recipient, and tone of
   the email.
2. Draft a subject line and body that accomplish the goal. Keep it concise
   and professional unless the goal specifies otherwise.
3. Produce a text artifact named `email-draft.txt` with the format:

   ```
   Subject: <subject>

   <body>
   ```

4. Do **not** send the email. This skill only produces a draft artifact for
   a human to review and send manually — sending mail is an approval-gated,
   not-yet-implemented capability.
5. Mark the agent complete once the draft artifact has been produced.
