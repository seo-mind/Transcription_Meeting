# Claude Memo 실행 가이드

## 사전 요구사항

| 도구 | 최소 버전 | 확인 명령어 |
|------|-----------|-------------|
| Python | 3.11+ | `python --version` |
| Node.js | 18+ | `node --version` |
| Docker | 20+ | `docker --version` |
| ffmpeg | 6+ | `ffmpeg -version` |

---

## 1. 환경 변수 설정

프로젝트 루트에 `.env` 파일 생성:

```bash
cp .env.example .env
```

`.env` 파일을 열어 API 키를 입력:

```env
# 필수: 둘 중 하나 이상 입력
CLAUDE_API_KEY=sk-ant-your-key-here
OPENAI_API_KEY=sk-your-key-here

# 기본 AI 제공자 선택 (claude 또는 openai)
DEFAULT_AI_PROVIDER=claude

# 선택: 화자 분리를 사용하려면 입력
HUGGINGFACE_TOKEN=hf_your-token-here
```

> **참고**: API 키 없이도 서비스는 실행되지만, AI 요약/비교/검색 기능이 제한됩니다.

---

## 2. PostgreSQL 시작

```bash
cd C:\Projects\claude_memo
docker compose up -d
```

DB 컨테이너 상태 확인:
```bash
docker ps
# claude_memo_db 컨테이너가 running 상태인지 확인
```

접속 정보:
- Host: `localhost:5432`
- DB: `claude_memo`
- User: `claude_memo`
- Password: `claude_memo_dev`

---

## 3. 백엔드 실행

### 3-1. 가상환경 및 의존성 설치

```bash
cd C:\Projects\claude_memo\backend
python -m venv .venv

# Windows
.venv\Scripts\activate
# Linux/Mac
# source .venv/bin/activate

pip install -e .
```

### 3-2. ML 의존성 설치 (음성 인식 사용 시)

```bash
# CPU 전용
pip install -e ".[ml]"

# NVIDIA GPU 사용 시 (CUDA 12.x)
pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu121
pip install openai-whisper pyannote.audio
```

> **주의**: Whisper large-v3 모델은 약 10GB RAM 필요. `turbo` 또는 `base` 모델 권장.
>
> **pyannote-audio**: HuggingFace에서 아래 3개 모델 모두 라이선스 동의가 필요합니다:
> 1. [pyannote/speaker-diarization-3.1](https://huggingface.co/pyannote/speaker-diarization-3.1) — 메인 화자 분리 파이프라인
> 2. [pyannote/segmentation-3.0](https://huggingface.co/pyannote/segmentation-3.0) — 음성 구간 분할 모델
> 3. [pyannote/speaker-diarization-community-1](https://huggingface.co/pyannote/speaker-diarization-community-1) — 화자 임베딩 모델
>
> 각 페이지에서 Company/university에 `Personal`, Website에 `N/A` 입력 후 **"Agree and access repository"** 클릭

### 3-3. DB 마이그레이션

```bash
cd C:\Projects\claude_memo\backend
alembic upgrade head
```

### 3-4. 서버 실행

```bash
cd C:\Projects\claude_memo\backend
# 먼저 실행 .venv\Scripts\activate
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

포트를 변경하려면 `--port` 옵션을 수정합니다:
```bash
uvicorn app.main:app --host 0.0.0.0 --port 8888 --reload
```

> **포트 변경 시 주의**: 백엔드 포트를 변경하면 다음 파일들도 함께 수정해야 합니다:
> - `.env` — `BACKEND_PORT`, `CORS_ORIGINS`
> - `frontend/next.config.ts` — rewrites의 destination URL
> - `frontend/src/app/api/v1/projects/[projectId]/meetings/upload/route.ts` — `BACKEND_URL`

확인:
```bash
curl http://localhost:8000/health
# {"status":"ok","version":"0.1.0"}
```

API 문서: http://localhost:8000/docs

---

## 4. 프론트엔드 실행

```bash
cd C:\Projects\claude_memo\frontend
npm install
npm run dev
```

포트를 변경하려면 `--port` 옵션을 추가합니다:
```bash
npm run dev -- --port 3333
```

> **포트 변경 시 주의**: 프론트엔드 포트를 변경하면 다음 파일들도 함께 수정해야 합니다:
> - `.env` — `FRONTEND_URL`, `CORS_ORIGINS`
> - `backend/app/config.py` — `cors_origins` 기본값

브라우저에서 http://localhost:3000 접속 (포트 변경 시 해당 포트)

---

## 5. 사용 흐름

### 기본 워크플로우

```
1. 대시보드(/)에서 프로젝트 생성
2. 프로젝트 상세에서 "회의 업로드" 클릭
3. 오디오 파일 드래그앤드롭 → 업로드
4. 자동 처리 파이프라인 실행:
   오디오 변환 → 화자 분리 → 음성 인식 → AI 요약 → 할일 추출 → 임베딩 → 비교
5. 회의 상세에서 트랜스크립트/요약/비교 확인
6. 보드(/board)에서 할 일 관리
7. 캘린더(/calendar)에서 일정 확인
```

### 페이지 구성

| 경로 | 설명 |
|------|------|
| `/` | 대시보드 - 프로젝트 목록 |
| `/projects/{id}` | 프로젝트 상세 - 회의 목록 |
| `/projects/{id}/meetings/{meetingId}` | 회의 상세 - 트랜스크립트/요약/비교 탭 |
| `/projects/{id}/board` | 칸반 보드 - 태스크 관리 |
| `/projects/{id}/calendar` | 월간 캘린더 |
| `/upload` | 오디오 업로드 |
| `/search` | 시맨틱 검색 |
| `/settings` | 설정 - API 키, 모델 선택 |

### 지원 오디오 형식

WAV, MP3, M4A, OGG, FLAC, WEBM, MP4, WMA, AAC (최대 2GB)

---

## 6. API 엔드포인트 요약

### 프로젝트
- `GET /api/v1/projects` - 목록
- `POST /api/v1/projects` - 생성
- `GET/PUT/DELETE /api/v1/projects/{id}` - 조회/수정/삭제

### 회의
- `GET /api/v1/projects/{id}/meetings` - 목록
- `POST /api/v1/projects/{id}/meetings/upload` - 오디오 업로드
- `GET /api/v1/meetings/{id}` - 상세
- `GET /api/v1/meetings/{id}/status` - 처리 상태
- `GET /api/v1/meetings/{id}/transcript` - 트랜스크립트
- `GET /api/v1/meetings/{id}/summary` - AI 요약
- `POST /api/v1/meetings/{id}/compare` - 비교 분석
- `GET /api/v1/meetings/{id}/comparable` - 비교 가능한 회의 목록

### 태스크 / 스프린트
- `GET/POST /api/v1/projects/{id}/tasks` - 태스크 관리
- `PUT/DELETE /api/v1/tasks/{id}` - 태스크 수정/삭제
- `GET/POST /api/v1/projects/{id}/sprints` - 스프린트 관리
- `GET /api/v1/sprints/{id}/burndown` - 번다운 차트

### 캘린더
- `GET/POST /api/v1/projects/{id}/calendar` - 이벤트 관리
- `PUT/DELETE /api/v1/calendar/{id}` - 이벤트 수정/삭제

### 검색 / 화자 / 설정
- `GET /api/v1/search?q=검색어` - 시맨틱 검색
- `GET /api/v1/projects/{id}/speakers` - 화자 목록
- `PUT /api/v1/speakers/{id}` - 화자 이름 변경
- `POST /api/v1/speakers/merge` - 화자 병합
- `GET/PUT /api/v1/settings` - 앱 설정

---

## 7. 프로젝트 구조

```
claude_memo/
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI 앱
│   │   ├── config.py            # 환경 설정
│   │   ├── database.py          # DB 연결
│   │   ├── models/              # SQLAlchemy 모델 (11개 테이블)
│   │   ├── schemas/             # Pydantic 스키마
│   │   ├── api/                 # 라우트 핸들러
│   │   │   ├── projects.py
│   │   │   ├── meetings.py
│   │   │   ├── transcripts.py
│   │   │   ├── summaries.py
│   │   │   ├── tasks.py
│   │   │   ├── sprints.py
│   │   │   ├── calendar.py
│   │   │   ├── search.py
│   │   │   ├── speakers.py
│   │   │   └── settings_api.py
│   │   ├── services/            # 비즈니스 로직
│   │   │   ├── pipeline_service.py      # 처리 파이프라인
│   │   │   ├── transcription_service.py # Whisper STT
│   │   │   ├── diarization_service.py   # 화자 분리
│   │   │   ├── summary_service.py       # AI 요약
│   │   │   ├── comparison_service.py    # 회의 비교
│   │   │   ├── embedding_service.py     # 벡터 임베딩
│   │   │   ├── audio_service.py         # 오디오 처리
│   │   │   └── file_service.py          # 파일 I/O
│   │   └── tasks/               # 백그라운드 태스크
│   └── alembic/                 # DB 마이그레이션
├── frontend/
│   └── src/
│       ├── app/                 # Next.js 페이지 (9개)
│       ├── components/          # React 컴포넌트
│       └── lib/                 # API 클라이언트, 타입
├── storage/                     # 파일 저장소 (자동 생성)
├── docker-compose.yml           # PostgreSQL + pgvector
├── .env                         # 환경 변수
└── GUIDE.md                     # 이 파일
```

---

## 8. 트러블슈팅

### DB 연결 실패
```bash
# Docker 컨테이너 확인
docker compose ps
docker compose logs db

# 재시작
docker compose down && docker compose up -d
```

### 마이그레이션 오류
```bash
# DB 초기화 후 재시도
docker compose down -v
docker compose up -d
# 잠시 대기 후
alembic upgrade head
```

### 오디오 처리 실패
- ffmpeg가 PATH에 있는지 확인: `ffmpeg -version`
- Whisper 모델이 설치되어 있는지 확인: `pip install openai-whisper`
- GPU 메모리 부족 시 `.env`에서 `WHISPER_DEVICE=cpu`로 변경

### AI 요약이 생성되지 않을 때
- `.env`에 API 키가 올바르게 입력되어 있는지 확인
- 웹 UI의 설정 페이지(`/settings`)에서 연결 테스트 실행
- `DEFAULT_AI_PROVIDER` 값이 키가 입력된 제공자와 일치하는지 확인

### 화자 분리가 작동하지 않을 때
- `HUGGINGFACE_TOKEN`이 설정되어 있는지 확인
- HuggingFace에서 pyannote 모델 3개 모두 라이선스 동의 필요 (3-2 참고)
- 403 Forbidden 에러 발생 시: 아직 동의하지 않은 모델이 있음
- 토큰 없이도 서비스 동작 (단순 에너지 기반 분리, 발화자 수 수동 지정 필요)
