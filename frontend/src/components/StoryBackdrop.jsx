import forest from '../assets/characters/storywood.svg';
import flyingReader from '../assets/characters/flying-reader.png';
import storyGuide from '../assets/characters/story-guide.png';

export default function StoryBackdrop() {
  return <div className="story-backdrop" aria-hidden="true">
    <div className="story-margin story-margin-left">
      <img className="story-wood" src={forest} alt="" />
      <span className="story-orbit" />
      <img className="story-visitor story-visitor-flying" src={flyingReader} alt="" />
      <span className="story-margin-label">A little wonder,<br />one page at a time.</span>
    </div>
    <div className="story-margin story-margin-right">
      <img className="story-wood" src={forest} alt="" />
      <span className="story-moon" />
      <img className="story-visitor story-visitor-guide" src={storyGuide} alt="" />
    </div>
  </div>;
}
