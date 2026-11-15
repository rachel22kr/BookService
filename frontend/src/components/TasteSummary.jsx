export default function TasteSummary({ profile }) {
  const { group, similarReaderCount, topGenres } = profile;
  return <>
    {group ? <p><strong>{group.genre} 취향 그룹</strong> · {group.memberCount}명 (나 포함)</p>
      : <p>아직 취향 정보가 없어요. 선호 장르를 선택하거나 독서 기록을 남겨보세요.</p>}
    <p>비슷한 독자 {similarReaderCount}명</p>
    {!!topGenres?.length && <p className="muted">{topGenres.map(item => `${item.genre} ${Math.round(item.share * 100)}%`).join(' · ')}</p>}
  </>;
}
