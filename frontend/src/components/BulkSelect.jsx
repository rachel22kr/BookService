import { useEffect, useMemo, useRef, useState } from 'react';
import ConfirmationDialog from './ConfirmationDialog.jsx';

// 이메일 목록처럼 여러 개를 골라 한 번에 지우는 기능 (내 책장, 읽고 싶은 책, 감상 기록에서 공통 사용)
// ids: 지금 화면에 보이는 항목들의 id. 보이지 않게 된 항목은 선택에서 자동으로 빠진다.
export function useBulkSelection(ids) {
  const [selected, setSelected] = useState(() => new Set());
  const key = ids.join(',');
  useEffect(() => {
    setSelected(current => {
      const visible = new Set(ids);
      const next = new Set([...current].filter(id => visible.has(id)));
      return next.size === current.size ? current : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return useMemo(() => ({
    selected,
    count: selected.size,
    allSelected: ids.length > 0 && ids.every(id => selected.has(id)),
    has: id => selected.has(id),
    toggle: id => setSelected(current => {
      const next = new Set(current);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    }),
    toggleAll: () => setSelected(current => ids.length > 0 && ids.every(id => current.has(id)) ? new Set() : new Set(ids)),
    clear: () => setSelected(new Set()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [selected, key]);
}

// 책 표지 옆 작은 선택 칸
export function SelectCheckbox({ selection, id, label }) {
  return <input type="checkbox" className="bulk-select-box" aria-label={`${label} 선택`}
    checked={selection.has(id)} onChange={() => selection.toggle(id)}
    onClick={event => event.stopPropagation()} />;
}

// 목록 위 막대: 전체 선택 칸 + 선택 개수 + 선택 삭제 버튼 (누르면 한 번 확인 후 하나씩 지움)
export function BulkSelectBar({ selection, total, actionLabel, doneLabel, confirmTitle, confirmMessage, pendingLabel, remove, notify, refresh }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const allBox = useRef(null);
  const some = selection.count > 0 && !selection.allSelected;
  useEffect(() => { if (allBox.current) allBox.current.indeterminate = some; }, [some]);
  if (!total) return null;

  async function run() {
    setBusy(true);
    const ids = [...selection.selected];
    let failed = 0;
    let lastError = '';
    for (const id of ids) {
      try { await remove(id); }
      catch (error) { failed += 1; lastError = error?.message || ''; }
    }
    setBusy(false);
    setConfirming(false);
    selection.clear();
    const done = ids.length - failed;
    if (failed) notify?.(`${done}개 처리, ${failed}개 실패했어요.${lastError ? ` ${lastError}` : ''}`, true);
    else notify?.(`${done}개를 ${doneLabel}`);
    refresh?.();
  }

  return <div className="bulk-select-bar">
    <label className="bulk-select-all">
      <input ref={allBox} type="checkbox" className="bulk-select-box" checked={selection.allSelected}
        onChange={selection.toggleAll} aria-label="전체 선택" />
      <span>{selection.count ? `${selection.count}개 선택됨` : '전체 선택'}</span>
    </label>
    {selection.count > 0 && <button type="button" className="btn-danger btn-sm" disabled={busy} onClick={() => setConfirming(true)}>
      선택 {actionLabel} ({selection.count})
    </button>}
    {confirming && <ConfirmationDialog className="remove-dialog" title={confirmTitle(selection.count)}
      cancel={() => setConfirming(false)} confirm={run} busy={busy} pendingLabel={pendingLabel}
      confirmLabel={actionLabel} confirmClass="btn-danger remove-confirm">
      {confirmMessage}
    </ConfirmationDialog>}
  </div>;
}
