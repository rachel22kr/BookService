export default function GenreResetButton({ label, onClick, disabled }) {
  return <button type="button" className="genre-reset" aria-label={label} title={label}
    disabled={disabled} onClick={onClick}>
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 11a8 8 0 1 1 2 6M4 5v6h6" />
    </svg>
  </button>;
}
