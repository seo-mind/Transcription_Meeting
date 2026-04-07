"use client";

import { useEffect, useState } from "react";
import { settingsApi } from "@/lib/api";

interface TestResult {
  provider: string;
  success: boolean;
  message: string;
}

export default function SettingsPage() {
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    settingsApi
      .get()
      .then(setSettings)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setMessage("");
    try {
      const result = await settingsApi.update(settings);
      setMessage(`${result.updated.length}개 설정이 저장되었습니다.`);
    } catch (err) {
      setMessage("저장에 실패했습니다.");
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async (provider: string) => {
    setTestResult(null);
    try {
      const result = await settingsApi.testConnection(provider);
      setTestResult({ provider, ...result });
    } catch (err) {
      setTestResult({
        provider,
        success: false,
        message: "연결 테스트에 실패했습니다.",
      });
    }
  };

  const updateSetting = (key: string, value: string) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  if (loading) {
    return <div className="p-8 text-[var(--muted-foreground)]">불러오는 중...</div>;
  }

  return (
    <div className="p-8 max-w-3xl mx-auto">
      <div className="mb-2">
        <a href="/" className="text-sm text-[var(--primary)] hover:underline">
          &larr; 대시보드
        </a>
      </div>

      <h1 className="text-2xl font-bold mb-8">설정</h1>

      <div className="space-y-8">
        {/* AI Provider Settings */}
        <section>
          <h2 className="text-lg font-semibold mb-4">AI 제공자</h2>
          <div className="space-y-4 p-4 rounded-lg border border-[var(--border)]">
            <div>
              <label className="block text-sm font-medium mb-1">기본 AI 제공자</label>
              <select
                value={settings.default_ai_provider || "openai"}
                onChange={(e) => updateSetting("default_ai_provider", e.target.value)}
                className="w-full px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--background)]"
              >
                <option value="claude">Claude (Anthropic)</option>
                <option value="openai">OpenAI GPT</option>
              </select>
            </div>

            {/* Claude settings */}
            <div className="p-3 rounded-md bg-[var(--muted)]">
              <h3 className="text-sm font-medium mb-2">Claude API</h3>
              <div className="space-y-2">
                <div>
                  <label className="block text-xs text-[var(--muted-foreground)] mb-1">API Key</label>
                  <input
                    type="password"
                    value={settings.claude_api_key || ""}
                    onChange={(e) => updateSetting("claude_api_key", e.target.value)}
                    placeholder="sk-ant-..."
                    className="w-full px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--background)] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--muted-foreground)] mb-1">모델</label>
                  <input
                    type="text"
                    value={settings.claude_model || "claude-sonnet-4-20250514"}
                    onChange={(e) => updateSetting("claude_model", e.target.value)}
                    className="w-full px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--background)] text-sm"
                  />
                </div>
                <button
                  onClick={() => handleTestConnection("claude")}
                  className="text-xs px-3 py-1 rounded border border-[var(--border)] hover:bg-[var(--accent)]"
                >
                  연결 테스트
                </button>
              </div>
            </div>

            {/* OpenAI settings */}
            <div className="p-3 rounded-md bg-[var(--muted)]">
              <h3 className="text-sm font-medium mb-2">OpenAI API</h3>
              <div className="space-y-2">
                <div>
                  <label className="block text-xs text-[var(--muted-foreground)] mb-1">API Key</label>
                  <input
                    type="password"
                    value={settings.openai_api_key || ""}
                    onChange={(e) => updateSetting("openai_api_key", e.target.value)}
                    placeholder="sk-..."
                    className="w-full px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--background)] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--muted-foreground)] mb-1">모델</label>
                  <input
                    type="text"
                    value={settings.openai_model || "gpt-4o"}
                    onChange={(e) => updateSetting("openai_model", e.target.value)}
                    className="w-full px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--background)] text-sm"
                  />
                </div>
                <button
                  onClick={() => handleTestConnection("openai")}
                  className="text-xs px-3 py-1 rounded border border-[var(--border)] hover:bg-[var(--accent)]"
                >
                  연결 테스트
                </button>
              </div>
            </div>

            {testResult && (
              <div className={`p-2 rounded text-sm ${testResult.success ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>
                {testResult.message}
              </div>
            )}
          </div>
        </section>

        {/* Whisper Settings */}
        <section>
          <h2 className="text-lg font-semibold mb-4">음성 인식 (Whisper)</h2>
          <div className="space-y-4 p-4 rounded-lg border border-[var(--border)]">
            <div>
              <label className="block text-sm font-medium mb-1">모델 크기</label>
              <select
                value={settings.whisper_model_size || "base"}
                onChange={(e) => updateSetting("whisper_model_size", e.target.value)}
                className="w-full px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--background)]"
              >
                <option value="tiny">tiny (가장 빠름, 낮은 품질)</option>
                <option value="base">base (빠름, 보통 품질)</option>
                <option value="small">small (보통, 좋은 품질)</option>
                <option value="medium">medium (느림, 높은 품질)</option>
                <option value="large-v3">large-v3 (가장 느림, 최고 품질)</option>
                <option value="turbo">turbo (빠름, 높은 품질)</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">디바이스</label>
              <select
                value={settings.whisper_device || "cpu"}
                onChange={(e) => updateSetting("whisper_device", e.target.value)}
                className="w-full px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--background)]"
              >
                <option value="cpu">CPU</option>
                <option value="cuda">CUDA (NVIDIA GPU)</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">HuggingFace Token (화자 분리용)</label>
              <input
                type="password"
                value={settings.huggingface_token || ""}
                onChange={(e) => updateSetting("huggingface_token", e.target.value)}
                placeholder="hf_..."
                className="w-full px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--background)] text-sm"
              />
              <p className="text-xs text-[var(--muted-foreground)] mt-1">
                pyannote-audio 화자 분리에 필요합니다. HuggingFace에서 발급받으세요.
              </p>
            </div>
          </div>
        </section>

        {/* Save button */}
        {message && (
          <div className="p-3 rounded-md bg-green-50 text-green-700 text-sm">
            {message}
          </div>
        )}

        <button
          onClick={handleSave}
          disabled={saving}
          className="w-full py-3 bg-[var(--primary)] text-[var(--primary-foreground)] rounded-lg hover:opacity-90 disabled:opacity-50"
        >
          {saving ? "저장 중..." : "설정 저장"}
        </button>
      </div>
    </div>
  );
}
