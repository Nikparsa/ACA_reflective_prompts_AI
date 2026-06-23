# Reflection and Self-Directed Learning in AI-Supported Programming Education

This project investigates the impact of reflective prompts on student engagement and problem-solving in automated code assessment.

ACA is a full-stack platform for coding assignments with automated grading, AI-assisted tutoring, and adaptive reflection support. It consists of a React frontend for students and teachers, an Express backend API with JWT authentication and file upload handling, and a Python runner service that executes assignment tests with pytest and reports scores back to the backend.

## Research Focus

The study examines reflection in programming education, where students complete guided reflection after each graded submission. Reflection prompts encourage students to analyze their strategy, difficulties, and revisions. Questions also address AI tool usage and understanding of generated code. Second-attempt submissions use dedicated revision prompts to support iterative learning.

## Features

The platform provides student and teacher accounts, an assignment workflow with built-in and teacher-created tasks, ZIP submissions, automated grading, and submission status tracking. After grading, students complete a multi-step reflection wizard. Teachers review submissions, reflections, and logged tutor conversations from the Teacher Center.

### AI-generated reflection questions

Reflection is no longer a single static form. Students answer two fixed core questions first (what they learned and what difficulties they had on attempt one; revision-focused questions on attempt two). The backend then calls a local Ollama model to generate follow-up questions based on the assignment brief, test results, and the student's prior answers. If an answer is too vague or contradicts the test feedback, the system may ask a probe question. Attempt one ends with standard Likert items on AI usage and problem-solving strategy; attempt two ends with a final revision question.

Reflection sessions are stored with a full question-and-answer transcript and optional quality flags for teacher review (`shallow`, `contradiction`, `off_topic`). If Ollama is unavailable, the backend falls back to assignment-based questions tied to failed tests.

### AI tutor chatbot

While working on an assignment, students can use an AI Tutor panel scoped to the selected task. The tutor gives hints and guiding questions only; it does not provide complete solutions. Conversations are stored in `tutorChatSessions` and can be reviewed by teachers under Tutor chat logs.

Both reflection and tutoring use the same local Ollama service. Students never call the model directly; only the backend does.

## Tech Stack

Frontend: React, Vite, Axios. Backend: Node.js, Express, Multer, JSON file persistence. Runner: Python, Flask, Pytest, pytest-json-report. Containerization: Docker and Docker Compose. AI: Ollama with an open-weight model (default `llama3.1:8b`).

## Project Structure

```text
backend/     Express API, Ollama integration, data storage
frontend/    React UI (assignments, reflection wizard, tutor chat)
runner/      Flask grading service
tasks/       Built-in assignment test suites
solution/    Sample solution file(s)
```

## Prerequisites

Node.js (current LTS recommended), Python 3.10 or newer, npm, and Ollama for AI features. Install Ollama from https://ollama.com. Without Ollama, reflection and tutoring still run using fallback responses.

## Quick Start

From the project root on Windows:

```powershell
.\start-project.ps1
```

This installs dependencies and starts Ollama (if installed), the backend on port 3000, the runner on port 5001, and the frontend dev server on port 5173. On first run it may pull the `llama3.1:8b` model, which can take several minutes.

Alternative scripts: `start.bat` on Windows CMD, `start-server.sh` on Linux/macOS.

After startup, open http://localhost:5173. Default accounts: `student@test.com` / `123456` and `teacher@test.com` / `123456`.

Restart the backend after code changes. If tutor or reflection endpoints return 404, the running backend process is likely outdated.

## Manual Local Start

Backend:

```bash
cd backend
npm install
npm start
```

Runner:

```bash
cd runner
python -m venv .venv
# Windows
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python runner.py
```

Frontend (development):

```bash
cd frontend
npm install
npm run dev
```

For production-like serving, run `npm run build` in `frontend` and serve the built files through the backend on http://localhost:3000.

## Docker

```bash
docker compose up --build
```

Frontend: http://localhost:5173. Backend API: http://localhost:3000/api. Runner health: http://localhost:5001/health.

## Behavior

Students may submit at most two times per assignment. Submissions must be ZIP files. The runner executes Python tests. Teachers can upload custom assignment test files stored server-side.

## Environment Variables

Backend: `PORT` (3000), `JWT_SECRET`, `RUNNER_URL` (http://localhost:5001), `OLLAMA_URL` (http://localhost:11434), `OLLAMA_MODEL` (llama3.1:8b), `OLLAMA_TIMEOUT_MS` (60000).

Runner: `PORT` (5001), `BACKEND_URL` (http://localhost:3000/api).

Frontend: `VITE_API_BASE_URL` (http://localhost:3000/api).

## API Endpoints

Authentication and assignments: `POST /api/auth/login`, `POST /api/auth/register`, `GET /api/assignments`, `POST /api/submissions`, `GET /api/submissions`, `POST /api/runner/callback`.

Adaptive reflection: `POST /api/reflections/session/start`, `POST /api/reflections/session/:sessionId/answer`, `POST /api/reflections/session/:sessionId/finish`, `GET /api/reflections`. Legacy single-shot submit: `POST /api/reflections`.

Tutor chat: `POST /api/tutor/session/start`, `POST /api/tutor/session/:sessionId/message`, `GET /api/tutor/sessions`, `GET /api/tutor/session/:sessionId`.

## Academic Context

This repository supports the thesis topic: "Reflection and Self-Directed Activity in AI-Supported Programming Education: Investigating the Impact of Reflective Prompts on Student Engagement and Problem-Solving in Automated Code Assessment."

The implementation combines automated grading with mandatory post-submission reflection, AI-generated follow-up questions, an assignment-scoped tutor chatbot, and teacher review tooling.

## Notes

Data is persisted under `backend/src/data/`. Built-in tests live in `tasks/<assignment-slug>/tests`. Plugin scaffolding exists for future multi-language support; the active grading path is Python-focused.
