## Agent skills

### Issue tracker

Track work in GitHub Issues for smartalex32/virtual-library. See docs/agents/issue-tracker.md.

### Triage labels

Use the five default triage labels. See docs/agents/triage-labels.md.

### Domain docs

Use the single project glossary and decision records. See docs/agents/domain.md.

### Implementation and review

Work on one unblocked issue per PR. Codex can lead implementation. Assign 3D modeling to Claude. Have Gemini review rendered visuals, including desktop and mobile states, and use Claude for that review if Gemini is unavailable. Report provider substitutions.

If neither Gemini nor Claude has usage available for a visual task, pause the entire scheduled loop immediately. Preserve work in progress and tell the user which issue is paused and why. Wait for the user to resume the loop before continuing, merging or starting another issue. Codex remains the fallback for nonvisual tasks only.

Run `npm run check` and obtain independent review of the proposed change. Fix findings and have the updated head reviewed. Merge only after approval, passing checks and any required GitHub reviews. An agent's assessment cannot satisfy a required GitHub review. Verify the merge and issue closure before choosing the next issue.
