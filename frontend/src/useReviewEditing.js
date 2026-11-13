import { useState } from 'react';

// 내 한줄평 수정·삭제 상태 (어느 한줄평을 고치는 중인지, 요청 중인지)
// onChanged: 수정·삭제가 끝난 뒤 목록을 다시 불러오는 함수
export function useReviewEditing({ api, notify, onChanged }) {
  const [editingId, setEditingId] = useState(null);
  const [busyId, setBusyId] = useState(null);

  async function save(review, { page, content }) {
    if (!Number.isInteger(page) || page < 1 || !content.trim()) return notify('페이지와 내용을 입력해주세요.', true);
    if (busyId !== null) return;
    setBusyId(review.id);
    try {
      await api.updateReview(review.id, { page, content: content.trim() });
      setEditingId(null); onChanged(); notify('한줄평 수정됨');
    } catch (e) { notify(e.message, true); }
    finally { setBusyId(null); }
  }

  async function remove(review) {
    if (busyId !== null || !window.confirm('이 한줄평을 삭제할까요? 받은 좋아요·공감도 함께 사라져요.')) return;
    setBusyId(review.id);
    try {
      await api.deleteReview(review.id);
      if (editingId === review.id) setEditingId(null);
      onChanged(); notify('한줄평 삭제됨');
    } catch (e) { notify(e.message, true); }
    finally { setBusyId(null); }
  }

  return { editingId, busyId, startEdit: review => setEditingId(review.id), cancelEdit: () => setEditingId(null), save, remove };
}
