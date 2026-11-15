export default function BookLikeButton({ title, pressed, disabled, onClick, className = '' }) {
  return <button type="button" className={`like-toggle ${className}`} aria-pressed={pressed}
    aria-label={pressed ? `${title} 좋아요 취소` : `${title} 읽고 싶은 책에 담기`}
    disabled={disabled} onClick={onClick}>
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"
      fill={pressed ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
      <path d="M12 6.1C10.6 4.5 9 3.5 6.8 3.5 4 3.5 2 5.8 2 8.6c0 3.8 3.9 7.6 9.4 11.6q.6.4 1.2 0C18.1 16.2 22 12.4 22 8.6c0-2.8-2-5.1-4.8-5.1-2.2 0-3.8 1-5.2 2.6Z" />
    </svg>
  </button>;
}
