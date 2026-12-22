'use client';

import { Check, MousePointer2, RotateCcw } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { Button } from '@/components/ui/button';
import { ProposalDiscernmentCue } from './ProposalDiscernmentCue';
import type { PendingProposal, UndoableBatch } from './panel-helpers';
import { ProposalChangeRow, changeSummary } from './ProposalChangeRow';
import { proposalTitleKeys } from './tool-labels';

type AiProposalSectionProps = {
  proposals: readonly PendingProposal[];
  batches: readonly UndoableBatch[];
  selectedByProposal: Readonly<Record<string, string[]>>;
  proposalBusy: string | null;
  onToggleChange: (proposalId: string, changeId: string) => void;
  onApplyProposal: (proposalId: string) => void;
  onDiscardProposal: (proposalId: string) => void;
  onUndoBatch: (batchId: string) => void;
  /** Present when at least one selected change of the card can be shown on screen. */
  canShow?: (proposal: PendingProposal) => boolean;
  onShowProposal?: (proposal: PendingProposal) => void;
};

export function AiProposalSection({
  proposals,
  batches,
  selectedByProposal,
  proposalBusy,
  onToggleChange,
  onApplyProposal,
  onDiscardProposal,
  onUndoBatch,
  canShow,
  onShowProposal,
}: AiProposalSectionProps) {
  const t = useTranslations('ai');
  const tPos = useTranslations('pos');
  const tSettings = useTranslations('settings');

  return (
    <>
      {proposals.map((proposal) => {
        const selectedIds = selectedByProposal[proposal.id] || [];
        const isProposalBusy = proposalBusy === proposal.id;
        return (
          <section
            key={proposal.id}
            data-testid="ai-proposal-card"
            className="space-y-2 rounded-xl border border-border bg-background p-3 text-xs"
          >
            <div className="font-semibold" data-testid="ai-proposal-title">
              {proposalTitleKeys(proposal.changes)
                .map((key) => t(key))
                .join(', ')}
            </div>
            <ul className="space-y-1.5">
              {proposal.changes.map((change) => (
                <li key={change.id} className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(change.id)}
                    onChange={() => onToggleChange(proposal.id, change.id)}
                    aria-label={changeSummary(t, change)}
                  />
                  <ProposalChangeRow change={change} />
                </li>
              ))}
            </ul>
            <ProposalDiscernmentCue changes={proposal.changes} />
            <div className="flex flex-wrap gap-2 pt-1">
              {onShowProposal && canShow?.(proposal) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isProposalBusy}
                  data-testid="ai-proposal-show"
                  onClick={() => onShowProposal(proposal)}
                >
                  <MousePointer2 size={14} className="me-1" />
                  {t('showMe')}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                disabled={isProposalBusy || selectedIds.length === 0}
                onClick={() => onApplyProposal(proposal.id)}
              >
                <Check size={14} className="me-1" />
                {tPos('applyCharge')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isProposalBusy}
                onClick={() => onDiscardProposal(proposal.id)}
              >
                {tSettings('discard')}
              </Button>
            </div>
          </section>
        );
      })}

      {batches.map((batch) => (
        <div
          key={batch.id}
          data-testid="ai-batch-undo-card"
          className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 p-2.5 text-xs"
        >
          <span className="truncate">
            {batch.changes.map((change) => changeSummary(t, change)).join(', ')}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={proposalBusy === batch.id}
            onClick={() => onUndoBatch(batch.id)}
          >
            <RotateCcw size={13} className="me-1" />
            {t('proposalUndo')}
          </Button>
        </div>
      ))}
    </>
  );
}
