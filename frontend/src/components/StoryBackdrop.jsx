import forest from '../assets/characters/storywood.svg';

export default function StoryBackdrop() {
  return <div className="story-backdrop" aria-hidden="true">
    <img className="story-wood story-wood-left" src={forest} alt="" />
    <img className="story-wood story-wood-right" src={forest} alt="" />
  </div>;
}
