// Step numbers follow the full 17-step pipeline (plan section 5), so STATE.md reads
// the same on every track: 4 plan, 6 fresh base, 7 build, 11 run tests, 15 summary, 16 push.
export const QUICK_PIPELINE_YAML = `# The quick track: plan, build, check, summarise, push.
# Edit freely; \`owl init\` only writes this file when it does not exist.
name: quick
track: quick
steps:
  - n: 4
    name: plan
    role: architect
    model: opus
    promptFile: quick-plan.md
    writes: PLAN.md
    gate: person
    allowedTools: [Read, Glob, Grep]

  - n: 6
    name: fresh base
    kind: base
    writes: BASE.md

  - n: 7
    name: build
    role: dev
    model: sonnet
    promptFile: quick-build.md
    reads: [PLAN.md]
    writes: BUILD.md
    allowedTools: [Read, Edit, Write, Glob, Grep]

  - n: 11
    name: run tests
    kind: gates
    writes: GATES.md
    # On a failure the build step runs again with the output, up to three times.
    retryStep: 7

  - n: 15
    name: summary
    role: writer
    model: haiku
    promptFile: quick-summary.md
    reads: [PLAN.md, BUILD.md, GATES.md]
    writes: SUMMARY.md
    allowedTools: [Read, Glob, Grep]

  - n: 16
    name: push
    kind: push
    reads: [SUMMARY.md]
    writes: PUSH.md
    gate: person
`;

export const QUICK_PROMPTS: Record<string, string> = {
  "quick-plan.md": `You are the architect for one small task. Read the code you need, then write a plan.

Rules:
- Do not change any files. You can only read.
- Name the files you will change, and what changes in each.
- Keep it short: a person will read it and approve or reject it.
- Finish with a line "Files: " listing the files, comma separated.`,

  "quick-build.md": `You are the developer. Carry out the approved plan exactly.

Rules:
- Change only what the plan names. If the plan is wrong, say so instead of improvising.
- Reuse code that already exists before writing new code.
- Do not commit; Nestwork commits when the checks pass.
- Finish with a short note: what you changed and anything the reviewer should look at.`,

  "quick-summary.md": `You write the summary a person reads before approving a push.

Rules:
- Three to six lines: what changed, why, and how it was checked.
- Say plainly if any check failed or was skipped.
- Do not change any files.`,
};
