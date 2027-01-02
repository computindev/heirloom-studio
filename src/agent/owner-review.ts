import type { Project } from "../schemas/commands";

type Target =
  | { kind: "saved_edit"; revision: number }
  | { kind: "pending_proposal"; revision: number; proposalId: string };

export type OwnerReview = Target | "invalid";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
// Older libraries derive the proposal identifier from the saved proposal.
const proposalId = (id: unknown): id is string =>
  typeof id === "string" && (uuid.test(id) || /^[a-f0-9]{64}$/i.test(id));

export function readOwnerReview(
  search: Record<string, unknown>,
): OwnerReview | undefined {
  const { review, revision, proposal } = search;
  if (review === undefined && revision === undefined && proposal === undefined)
    return;
  if (
    typeof revision === "number" &&
    Number.isSafeInteger(revision) &&
    revision >= 0
  ) {
    if (review === "edit" && proposal === undefined)
      return { kind: "saved_edit", revision };
    if (review === "proposal" && proposalId(proposal)) {
      return { kind: "pending_proposal", revision, proposalId: proposal };
    }
  }
  return "invalid";
}

export function currentReview(
  p: Project,
  target: OwnerReview,
): target is Target {
  if (
    target === "invalid" ||
    !p.catalog ||
    !p.edl ||
    p.revision !== target.revision ||
    p.run.status === "queued" ||
    p.run.status === "running"
  )
    return false;
  return target.kind === "pending_proposal"
    ? !!p.proposal && p.proposalId === target.proposalId
    : !p.proposal && !p.proposalId;
}

export function ownerDestination(p: Project, kind: Target["kind"]) {
  if (!uuid.test(p.id) || !Number.isSafeInteger(p.revision) || p.revision < 0)
    return;
  const { revision } = p;
  const base = `/projects/${p.id}/director`;
  if (kind === "saved_edit" && currentReview(p, { kind, revision })) {
    return { kind, href: `${base}?review=edit&revision=${revision}` };
  }
  if (
    kind === "pending_proposal" &&
    proposalId(p.proposalId) &&
    currentReview(p, { kind, revision, proposalId: p.proposalId })
  ) {
    return {
      kind,
      href: `${base}?review=proposal&revision=${revision}&proposal=${p.proposalId}`,
    };
  }
}
