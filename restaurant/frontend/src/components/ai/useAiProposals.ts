'use client';

import { useCallback, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useTranslations } from 'use-intl';
import api from '@/lib/api';
import { announceAiCardSaved } from '@/store/ai-show-me';
import { apiErrorMessage, type PendingProposal, type UndoableBatch } from './panel-helpers';

/** Pending proposals, undoable batches and their apply, discard and undo actions. */
export function useAiProposals() {
  const tCommon = useTranslations('common');
  const tSaved = useTranslations('tableQr');
  const [proposals, setProposals] = useState<PendingProposal[]>([]);
  const [batches, setBatches] = useState<UndoableBatch[]>([]);
  const [selectedByProposal, setSelectedByProposal] = useState<Record<string, string[]>>({});
  const [proposalBusy, setProposalBusy] = useState<string | null>(null);
  const latestRef = useRef<PendingProposal[]>([]);

  const refresh = useCallback(async () => {
    try {
      const { data } = await api.get('/ai/proposals');
      const nextProposals = Array.isArray(data?.proposals)
        ? (data.proposals as PendingProposal[])
        : [];
      setProposals(nextProposals);
      setBatches(Array.isArray(data?.batches) ? (data.batches as UndoableBatch[]) : []);
      latestRef.current = nextProposals;
      setSelectedByProposal((prev) => {
        const next: Record<string, string[]> = {};
        for (const proposal of nextProposals) {
          const validIds = new Set(proposal.changes.map((c) => c.id));
          const existing = prev[proposal.id];
          next[proposal.id] = existing
            ? existing.filter((id) => validIds.has(id))
            : proposal.changes.map((c) => c.id);
        }
        return next;
      });
      return nextProposals;
    } catch {
      /* ignore background refresh failure */
      return latestRef.current;
    }
  }, []);

  const toggleChange = useCallback((proposalId: string, changeId: string) => {
    setSelectedByProposal((prev) => {
      const current = prev[proposalId] || [];
      const next = current.includes(changeId)
        ? current.filter((id) => id !== changeId)
        : [...current, changeId];
      return { ...prev, [proposalId]: next };
    });
  }, []);

  const act = useCallback(
    async (busyId: string, request: () => Promise<unknown>, failText: string, okText?: string) => {
      if (proposalBusy) return false;
      setProposalBusy(busyId);
      try {
        await request();
        if (okText) {
          toast.success(okText);
          announceAiCardSaved();
        }
        await refresh();
        return true;
      } catch (error: unknown) {
        toast.error(apiErrorMessage(error) || failText);
        return false;
      } finally {
        setProposalBusy(null);
      }
    },
    [proposalBusy, refresh],
  );

  const apply = (proposalId: string) => {
    const selectedIds = selectedByProposal[proposalId] || [];
    if (selectedIds.length === 0) return;
    void act(
      proposalId,
      () => api.post(`/ai/proposals/${encodeURIComponent(proposalId)}/apply`, { selectedIds }),
      tCommon('saveFailed'),
      tSaved('saved'),
    );
  };
  /** "Show me" confirms through here: the same apply request as the card, for the shown changes. */
  const applySelected = (proposalId: string, selectedIds: string[]) =>
    selectedIds.length === 0
      ? Promise.resolve(false)
      : act(
          proposalId,
          () => api.post(`/ai/proposals/${encodeURIComponent(proposalId)}/apply`, { selectedIds }),
          tCommon('saveFailed'),
        );
  const discard = (proposalId: string) =>
    void act(
      proposalId,
      () => api.post(`/ai/proposals/${encodeURIComponent(proposalId)}/discard`),
      tCommon('failedToDelete'),
    );
  const undo = (batchId: string) =>
    void act(
      batchId,
      () => api.post(`/ai/batches/${encodeURIComponent(batchId)}/undo`),
      tCommon('saveFailed'),
      tSaved('saved'),
    );

  return {
    proposals,
    latestRef,
    batches,
    selectedByProposal,
    proposalBusy,
    refresh,
    toggleChange,
    apply,
    applySelected,
    discard,
    undo,
  };
}
