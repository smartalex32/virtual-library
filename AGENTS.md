## Agent skills

### Issue tracker

Track work in GitHub Issues for smartalex32/virtual-library. See docs/agents/issue-tracker.md.

### Triage labels

Use the five default triage labels. See docs/agents/triage-labels.md.

### Domain docs

Use the single project glossary and decision records. See docs/agents/domain.md.

### Scene approval

Before modeling any asset for a new scene, building a 3D blockout or assembling the environment, show the user a 2D mockup and obtain explicit approval. This starts with the first Reading Nook. Follow the [scene approval process](docs/adr/0009-preserve-layouts-across-themes.md) for each room and theme pairing. Pause the scheduled loop while approval is missing. Record the approved revision and scope on the relevant issue before assigning modeling to Claude. Agent reviews and schedule restarts cannot grant the user's approval.

### Implementation and review

Work on one unblocked issue per PR. Codex can lead implementation. Assign 3D modeling to Claude. Have Gemini review rendered visuals, including desktop and mobile states, and use Claude for that review if Gemini is unavailable. Report provider substitutions.

If neither Gemini nor Claude has usage available for a visual task, pause the entire scheduled loop immediately. Preserve work in progress and tell the user which issue is paused and why. Wait for the user to resume the loop before continuing, merging or starting another issue. Codex remains the fallback for nonvisual tasks only.

Run `npm run check` and obtain independent review of the proposed change. Fix findings and have the updated head reviewed. Merge only after approval, passing checks and any required GitHub reviews. An agent's assessment cannot satisfy a required GitHub review. Verify the merge and issue closure before choosing the next issue.
