import { useId, useState } from 'react';

export default function HelpHeading({ heading, label, children }) {
  const [open, setOpen] = useState(false);
  const helpId = useId();

  return <div className="help-heading" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    {heading}
    {label && <button type="button" className="help-heading-button"
      aria-label={label} aria-expanded={open} aria-controls={open ? helpId : undefined}
      onClick={() => setOpen(value => !value)} onKeyDown={event => {
        if (event.key === 'Escape') setOpen(false);
      }}>?</button>}
    {open && <div id={helpId} className="help-heading-panel">{children}</div>}
  </div>;
}
