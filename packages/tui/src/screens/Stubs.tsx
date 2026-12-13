import { Box } from "ink";
import { T } from "../components/primitives.js";

/** Screen 11 for phase 1: the journal arrives with phase 3. */
export function Journal() {
  return (
    <Box marginTop={1} flexDirection="column">
      <T role="textStrong" bold>
        The journal arrives in phase 3.
      </T>
      <T role="muted">
        Findings from each run will be kept here, checked, and handed to the next agent.
      </T>
    </Box>
  );
}
