import mark from '../assets/bookmarked-icon.svg';

export default function BrandWordmark() {
  return <>
    <img className="brand-mark" src={mark} alt="" width="32" height="32" />
    <span className="brand-wordmark">BookMarked</span>
  </>;
}
