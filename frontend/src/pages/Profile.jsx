import { useState } from 'react';
import { Empty, Loading } from '../components/UI.jsx';
import GenreResetButton from '../components/GenreResetButton.jsx';
import { useResource } from '../useResource.js';

const MAX_GENRES = 5;

export default function Profile({ api, user, notify, refresh, openShelfTab, showReviews }) {
  const { data, loading, error, retry } = useResource(
    signal => Promise.all([api.taste(signal), api.genres(signal)]), [api],
  );

  return <section className="profile-page">
    <h1 className="page-title">마이페이지</h1>
    <div className="profile-account">
      <span className="profile-initial" aria-hidden="true">{user.name.slice(0, 1)}</span>
      <div><strong>{user.name}</strong><p>{user.email}</p></div>
    </div>
    <section className="profile-block" aria-labelledby="profile-activity">
      <h2 id="profile-activity">내 독서</h2>
      <div className="profile-shortcuts">
        <button type="button" onClick={() => openShelfTab('all')}>내 책장 <span aria-hidden="true">→</span></button>
        <button type="button" onClick={() => openShelfTab('liked')}>읽고 싶은 책 <span aria-hidden="true">→</span></button>
        <button type="button" onClick={showReviews}>감상 기록 <span aria-hidden="true">→</span></button>
      </div>
    </section>
    <section className="profile-block" aria-labelledby="profile-taste">
      <h2 id="profile-taste">독서 취향</h2>
      {loading ? <Loading /> : error ? <Empty error onRetry={retry}>{error}</Empty>
        : <GenrePreferences api={api} initialProfile={data[0]} genres={data[1]} notify={notify} refresh={refresh} />}
    </section>
    <div className="profile-shortcuts profile-install-shortcut">
      <a href="https://shadow-visitor-91e.notion.site/Notion-423288d867cd80af8d71dd7ce1628a53?source=copy_link">
        홈 화면에 추가하는 방법 <span aria-hidden="true">→</span>
      </a>
    </div>
  </section>;
}

function GenrePreferences({ api, initialProfile, genres, notify, refresh }) {
  const [profile, setProfile] = useState(initialProfile);
  const [selected, setSelected] = useState(initialProfile.preferredGenres);
  const [saving, setSaving] = useState(false);
  const saved = profile.preferredGenres;
  const changed = selected.length !== saved.length || selected.some(genre => !saved.includes(genre));
  const options = [...new Set([...genres.map(({ genre }) => genre), ...saved])];

  function toggleGenre(genre) {
    setSelected(current => current.includes(genre)
      ? current.filter(item => item !== genre)
      : [...current, genre]);
  }

  async function saveGenres(nextGenres) {
    if (saving) return;
    setSaving(true);
    try {
      const updated = await api.saveGenres(nextGenres);
      setProfile(updated);
      setSelected(updated.preferredGenres);
      refresh();
      notify(updated.preferredGenres.length ? '선호 장르를 저장했어요.' : '선호 장르를 해제했어요.');
    } catch (error) {
      notify(error.message, true);
    } finally {
      setSaving(false);
    }
  }

  return <>
    <p className="profile-taste-summary">{saved.length > 0 && profile.group
      ? <><strong>{profile.group.genre} 취향 그룹</strong> · 비슷한 독자 {profile.similarReaderCount}명</>
      : '선호 장르를 고르면 도서 추천에 반영돼요.'}</p>
    <form className="genre-preferences" aria-labelledby="profile-genres" onSubmit={event => {
      event.preventDefault();
      if (changed) saveGenres(selected);
    }}>
      <div className="genre-heading">
        <h3 id="profile-genres">선호 장르</h3>
        <span className="genre-count">{selected.length} / {MAX_GENRES} 선택</span>
      </div>
      {options.length > 0 ? <div className="genre-options">
        {options.map(genre => {
          const pressed = selected.includes(genre);
          return <button key={genre} type="button" aria-pressed={pressed}
            disabled={saving || (!pressed && selected.length >= MAX_GENRES)} onClick={() => toggleGenre(genre)}>
            {genre}
          </button>;
        })}
      </div> : <Empty>선택할 수 있는 장르가 아직 없어요.</Empty>}
      {options.length > 0 && <div className="genre-actions">
        <button type="submit" className="btn-primary" disabled={saving || !changed}>
          {saving ? '저장 중…' : '선호 장르 저장'}
        </button>
        {saved.length > 0 && <GenreResetButton label="선호 장르 모두 해제" disabled={saving}
          onClick={() => saveGenres([])} />}
      </div>}
    </form>
  </>;
}
