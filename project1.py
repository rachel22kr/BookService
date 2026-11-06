import React, { useState, useEffect } from "react";
import { tasteApi, GenreOption, TasteProfile } from "../api/tasteApi";

const MAX_PREFERRED_GENRES = 5;

export const UserProfilePage: React.FC = () => {
  // 1. 기본 프로필 상태 (이름, 비밀번호 등)
  const [name, setName] = useState<string>("");
  const [currentPassword, setCurrentPassword] = useState<string>("");
  const [newPassword, setNewPassword] = useState<string>("");
  const [profileSaving, setProfileSaving] = useState<boolean>(false);
  const [profileMsg, setProfileMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // 2. 취향 / 선호 장르 상태
  const [options, setOptions] = useState<GenreOption[]>([]);
  const [profile, setProfile] = useState<TasteProfile | null>(null);
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [genreSaving, setGenreSaving] = useState<boolean>(false);
  const [genreMsg, setGenreMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // 초기 데이터 로드
  useEffect(() => {
    async function loadData() {
      try {
        setLoading(true);
        const [genreRes, profileRes] = await Promise.all([
          tasteApi.getGenreOptions(),
          tasteApi.getProfile(),
        ]);
        setOptions(genreRes);
        setProfile(profileRes);
        setSelectedGenres(profileRes.preferredGenres ?? []);
      } catch (err) {
        setGenreMsg({ type: "error", text: err instanceof Error ? err.message : "데이터 로딩 실패" });
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, []);

  // 기본 프로필(이름/비밀번호) 변경 핸들러
  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    try {
      setProfileSaving(true);
      // TODO: 백엔드 유저 프로필 수정 API (예: PUT /api/user/profile) 호출
      const res = await fetch("/api/user/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, currentPassword, newPassword }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || "프로필 수정 실패");
      }
      setProfileMsg({ type: "success", text: "기본 프로필 정보가 수정되었습니다." });
      setCurrentPassword("");
      setNewPassword("");
    } catch (err) {
      setProfileMsg({ type: "error", text: err instanceof Error ? err.message : "수정에 실패했습니다." });
    } finally {
      setProfileSaving(false);
    }
  };

  // 장르 선택 토글
  const handleToggleGenre = (genre: string) => {
    setGenreMsg(null);
    if (selectedGenres.includes(genre)) {
      setSelectedGenres(selectedGenres.filter((g) => g !== genre));
    } else {
      if (selectedGenres.length >= MAX_PREFERRED_GENRES) {
        setGenreMsg({ type: "error", text: `선호 장르는 최대 ${MAX_PREFERRED_GENRES}개까지 선택 가능합니다.` });
        return;
      }
      setSelectedGenres([...selectedGenres, genre]);
    }
  };

  // 선호 장르 저장
  const handleSaveGenres = async () => {
    setGenreMsg(null);
    try {
      setGenreSaving(true);
      const updatedProfile = await tasteApi.setPreferredGenres(selectedGenres);
      setProfile(updatedProfile);
      setGenreMsg({ type: "success", text: "선호 장르가 성공적으로 저장되었습니다." });
    } catch (err) {
      setGenreMsg({ type: "error", text: err instanceof Error ? err.message : "장르 저장 실패" });
    } finally {
      setGenreSaving(false);
    }
  };

  if (loading) return <div className="p-8 text-center text-gray-500">프로필 불러오는 중...</div>;

  return (
    <div className="max-w-3xl mx-auto p-6 space-y-8">
      <h1 className="text-2xl font-bold text-gray-900 border-b pb-4">마이페이지 / 프로필 설정</h1>

      {/* 1. 기본 회원 정보 수정 폼 */}
      <section className="bg-white p-6 rounded-xl shadow-md space-y-4">
        <h2 className="text-lg font-bold text-gray-800">👤 기본 정보 수정</h2>
        {profileMsg && (
          <div className={`p-3 text-sm rounded-md ${profileMsg.type === "success" ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>
            {profileMsg.text}
          </div>
        )}
        <form onSubmit={handleUpdateProfile} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">이름 / 닉네임</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="변경할 이름을 입력하세요"
              className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">현재 비밀번호</label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="현재 비밀번호"
                className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">새 비밀번호</label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="새 비밀번호 (선택)"
                className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={profileSaving}
              className="px-5 py-2 bg-gray-800 hover:bg-gray-900 text-white text-sm font-medium rounded-lg transition"
            >
              {profileSaving ? "수정 중..." : "기본 정보 변경"}
            </button>
          </div>
        </form>
      </section>

      {/* 2. 내 취향 분석 요약 */}
      {profile && (
        <section className="bg-white p-6 rounded-xl shadow-md space-y-4">
          <h2 className="text-lg font-bold text-gray-800">📊 독서 취향 리포트</h2>
          <div className="grid grid-cols-2 gap-4">
            <div className="p-4 bg-blue-50 rounded-lg">
              <span className="text-xs text-gray-500 block">내 대표 취향 그룹</span>
              <span className="text-base font-bold text-blue-800">
                {profile.group ? `${profile.group.genre} (${profile.group.memberCount}명)` : "분석 데이터 부족"}
              </span>
            </div>
            <div className="p-4 bg-green-50 rounded-lg">
              <span className="text-xs text-gray-500 block">유사 취향 독자</span>
              <span className="text-base font-bold text-green-800">{profile.similarReaderCount}명</span>
            </div>
          </div>
        </section>
      )}

      {/* 3. 선호 장르 선택 & 저장 */}
      <section className="bg-white p-6 rounded-xl shadow-md space-y-4">
        <div>
          <h2 className="text-lg font-bold text-gray-800">🎯 선호 장르 선택</h2>
          <p className="text-xs text-gray-500 mt-1">
            관심 장르를 최대 {MAX_PREFERRED_GENRES}개 선택하세요. (선택: {selectedGenres.length}/{MAX_PREFERRED_GENRES})
          </p>
        </div>

        {genreMsg && (
          <div className={`p-3 text-sm rounded-md ${genreMsg.type === "success" ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>
            {genreMsg.text}
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-2">
          {options.map((opt) => {
            const isSelected = selectedGenres.includes(opt.genre);
            return (
              <button
                key={opt.genre}
                type="button"
                onClick={() => handleToggleGenre(opt.genre)}
                className={`px-3.5 py-1.5 text-sm rounded-full transition border ${
                  isSelected
                    ? "bg-blue-600 text-white border-blue-600 font-medium"
                    : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
                }`}
              >
                {opt.genre} <span className="text-xs opacity-75">({opt.bookCount})</span>
              </button>
            );
          })}
        </div>

        <div className="flex justify-end pt-4">
          <button
            type="button"
            onClick={handleSaveGenres}
            disabled={genreSaving}
            className="px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm rounded-lg transition"
          >
            {genreSaving ? "저장 중..." : "선호 장르 저장"}
          </button>
        </div>
      </section>
    </div>
  );
};