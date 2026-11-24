import mark from '../assets/bookmarked-icon.svg';

export default function BrandWordmark() {
  return <>
    <span className="brand-seal" aria-hidden="true"><img className="brand-mark" src={mark} alt="" width="32" height="32" /></span>
    <span className="brand-lettering"><span className="brand-wordmark">Book<span className="brand-wordmark-accent">Marked</span></span></span>
  </>;
}
