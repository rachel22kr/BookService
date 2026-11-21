export default function TasteSummary({ profile }) {
  const { group, similarReaderCount, topGenres } = profile;

  return <>
    {group ? <p className="taste-profile-group">
      <strong>{group.genre} 취향 그룹</strong>
      <span>{group.memberCount === 1 ? '현재 나만 속해 있어요' : `비슷한 독자 ${similarReaderCount}명`}</span>
    </p> : <p>아직 취향 정보가 없어요. 선호 장르를 선택하거나 독서 기록을 남겨보세요.</p>}
    {!!topGenres?.length && <p className="taste-profile-genres">
      <strong>내 장르 비중</strong>
      <span>{topGenres.map(item => `${item.genre} ${Math.round(item.share * 100)}%`).join(' · ')}</span>
    </p>}
  </>;
}
