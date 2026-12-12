import { Box, Text } from "ink";
import { Divider, KeyHint, StatusGlyph, T } from "../components/primitives.js";
import { Modal } from "../components/Modal.js";
import { TextField } from "../components/TextField.js";
import { fmtTokens } from "../format.js";
import { useLayout } from "../layout.js";
import type { ApprovalVm } from "../model/types.js";
import { useTheme } from "../theme/theme.js";

const TITLES: Record<string, { title: string; section: string }> = {
  plan: { title: "Approve plan", section: "Plan" },
  approach: { title: "Approve approach", section: "This step" },
  manual_check: { title: "Manual check", section: "Check script" },
  push: { title: "Approve push", section: "Pull request text" },
  merge: { title: "Approve merge", section: "Pull request text" },
  escalation: { title: "Needs a decision", section: "What happened" },
};

const MODAL_SHARE = 0.72;
const FIXED_ROWS = 17;
const MIN_PLAN_ROWS = 2;

/** `(like this)` stays muted, so the plan reads as steps with notes. Cut at the edge, never wrapped. */
function WithNotes({ text }: { text: string }) {
  return (
    <Text wrap="truncate-end">
      {text.split(/(\([^)]*\))/).map((part, i) =>
        part.startsWith("(") ? (
          <T key={i} role="muted">
            {part}
          </T>
        ) : (
          <T key={i}>{part}</T>
        ),
      )}
    </Text>
  );
}

export interface ApprovalModalProps {
  approval: ApprovalVm;
  total: number;
  feedback: string;
  /** The feedback field has the keyboard. */
  typing: boolean;
  /** The full text of the step's file, when the person asked to see it all. */
  fullText?: string | undefined;
  onFeedback(value: string): void;
  onSubmitFeedback(value: string): void;
}

/** Screen 3: what is being approved, what happens next, and a feedback field for a rejection. */
export function ApprovalModal({
  approval,
  total,
  feedback,
  typing,
  fullText,
  onFeedback,
  onSubmitFeedback,
}: ApprovalModalProps) {
  const theme = useTheme();
  const { height } = useLayout();
  const sep = ` ${theme.symbol("separator")} `;
  const names = TITLES[approval.kind] ?? { title: "Approve", section: "Details" };
  const planRows = Math.max(
    MIN_PLAN_ROWS,
    height - FIXED_ROWS - Math.min(approval.onApproval.length, 5),
  );
  const planLines = fullText ? fullText.split("\n") : approval.plan;
  const shown = planLines.slice(0, planRows);
  const hidden = planLines.length - shown.length;
  const meta = [
    `${approval.track} track`,
    approval.mode,
    approval.model,
    approval.tokens ? `${fmtTokens(approval.tokens)} tokens` : undefined,
    `${approval.minutes}m`,
    approval.files ? `${approval.files} files in ${approval.modules} modules` : undefined,
  ].filter(Boolean);
  return (
    <Modal
      tone="needsYou"
      title={
        <Box>
          <StatusGlyph state="needsYou" />
          <T role="textStrong" bold>{` ${names.title}`}</T>
          <T role="muted">{`${sep}step ${approval.step}${sep}${approval.agent}${sep}${approval.task} ${approval.slug}`}</T>
        </Box>
      }
      share={MODAL_SHARE}
      right={`${approval.waiting} waiting`}
    >
      <Box marginTop={1}>
        <T role="muted" wrap="truncate-end">
          {meta.join(sep)}
        </T>
      </Box>
      <Divider width={20} />
      <T role="textStrong" bold>
        {names.section}
      </T>
      {shown.map((line, i) => (
        <Box key={i}>
          {fullText ? null : (
            <Box marginRight={1}>
              <T role="muted">{i + 1}</T>
            </Box>
          )}
          <WithNotes text={line} />
        </Box>
      ))}
      {hidden > 0 ? <T role="muted">{`+ ${hidden} more. Press v to see all of it.`}</T> : null}
      {approval.onApproval.length ? (
        <>
          <Divider width={20} />
          <T role="textStrong" bold>
            On approval, Owlly will
          </T>
          {approval.onApproval.slice(0, 5).map((line) => (
            <Box key={line}>
              <Box marginRight={1}>
                <T role="focus">{theme.symbol("crumb")}</T>
              </Box>
              <WithNotes text={line} />
            </Box>
          ))}
        </>
      ) : null}
      <Divider width={20} />
      <TextField
        label="feedback for the agent (used if you reject)"
        value={feedback}
        focused={typing}
        onChange={onFeedback}
        onSubmit={onSubmitFeedback}
        placeholder="what should change?"
      />
      <Box marginTop={1} flexWrap="wrap">
        <KeyHint k="a" label="approve" tone="needsYou" />
        <KeyHint k="r" label="reject with feedback" />
        {approval.file ? <KeyHint k="e" label="edit plan" /> : null}
        {approval.file ? <KeyHint k="v" label="view full plan" /> : null}
        {total > 1 ? <KeyHint k="tab" label="next" /> : null}
        <KeyHint k="esc" label="later" />
      </Box>
    </Modal>
  );
}
