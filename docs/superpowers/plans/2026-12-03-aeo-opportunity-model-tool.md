# AEO Opportunity Model Tool Planning Brief

The AEO Opportunity Model Tool will be a new staff tool under **Tools → New Business**, alongside AEO Outbound Snapshot. This brief records the integration for [draft PR #626](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/626) and the product decisions that will determine the build.

## Navigation and access

- Add a second entry to the New Business team in `TEAMS`, labeled **AEO Opportunity Model Tool**. The Tools index derives the team count from the registry, so it will show **2 tools**. The team sidebar renders both entries from the same registry. [Registry](../../../lib/constants.ts) · [Tools index](../../../app/tools/page.tsx) · [Team sidebar](../../../components/layout/sidebar.tsx)
- Use `/tools/new-business/aeo-opportunity-model` as the proposed workspace URL. This static route would sit alongside Snapshot’s existing detail and settings routes. The New Business card currently opens Snapshot at `/tools/new-business`. The team sidebar opens tool links in a new browser tab. [Snapshot workspace](../../../app/tools/new-business/page.tsx) · [Tools layout](../../../app/tools/layout.tsx)
- Call `requireStaff()` at the top of the workspace page, before loading data. Apply any tool-specific access rules from the brief to the page and to every server action or route that needs them. [Staff page guard](../../../lib/auth/page-access.ts) · [Protected-page test](../../../lib/auth/protected-pages.test.ts)

## Details needed for the build plan

1. **Purpose and first release.** Who uses the tool, at what point in New Business, and what decision should it help them make? What must the first version do for the team to use it on a real opportunity?
2. **Workflow and inputs.** Walk through one typical use from opening the tool to finishing. What does staff type, select, or upload? Which fields are required, which have defaults, and where does each prefilled value come from? If the tool starts from a prospect, project, or domain, how should it find and identify that record?
3. **Model rules.** What does the model calculate or recommend? Supply any existing rules, formulas, weights, thresholds, assumptions, units, and date windows. If ranking or estimated lift is involved, specify the baseline and how to handle ties, missing data, and zero values. Mark any rules the team still needs to decide.
4. **Results and follow-through.** What should staff see first, and what detail or source evidence should they be able to inspect? If the result needs edits, saved runs, exports, or prospect sharing, describe who does each action and where the result goes.
5. **Access and acceptance.** Who can use the first release, and who signs off on it? Provide one example with known inputs and expected results. An anonymized example is fine. List any cases that must work on day one and anything deliberately deferred.

A working example or draft is enough to start. A spreadsheet, sample run, screenshots, a recording, or an existing report can show the workflow and expected result. The questions above can fill in what the example leaves open.

## Build plan sequence

1. Turn the example and requirements into a screen flow, a spec for inputs and outputs, calculation rules, and acceptance criteria.
2. Add the workspace and navigation on the feature branch. Use the shared Tools layout and the repo’s staff access checks.
3. Implement the model and only the screens, data connections, persistence, and actions needed for the first release. Identify opportunities to reuse existing reporting helpers once the input and metric definitions are known.
4. Verify both tools are reachable from New Business, Snapshot’s detail and settings routes still resolve, and each role sees the intended result. Use the worked example to verify the model and add cases for the relevant missing-data and error behavior. Register new Vitest paths or API routes as needed. Run changed-file lint and `make check` locally on the PR head. [Vitest configuration](../../../vitest.config.ts) · [API route inventory](../../../lib/auth/api-routes.test.ts) · [Local checks](../../../Makefile)
