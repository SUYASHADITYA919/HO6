# <img width="32" height="32" alt="favicon-32x32" src="https://github.com/user-attachments/assets/181d3028-5ef8-4497-ba29-8dbac32ef5d9" /> TrueTrace


### **Real Code Paths. Zero AI Guesswork.**

TrueTrace is a graph-grounded codebase intelligence platform built for **HackOdisha 6.0 (Graphify Track)**. By transforming Graphify knowledge graphs into interactive dependency maps, issue-to-subgraph traces, and blast-radius previews, TrueTrace gives developers and AI coding agents verified structural context before a single line of code is changed.

---

## 📑 Table of Contents

- [🎯 Overview](#-overview)
- [✨ Key Features](#-key-features)
- [🧠 How It Uses Graphify](#-how-it-uses-graphify)
- [🛠️ Tech Stack](#️-tech-stack)
- [📂 Project Structure](#-project-structure)
- [⚡ Getting Started](#-getting-started)
- [🔌 API Endpoints](#-api-endpoints)
- [👥 Team & Contributors](#-team--contributors)
- [📜 License](#-license)

---

## 🎯 Overview

Navigating an unfamiliar repository, triaging GitHub issues, or estimating the blast radius of a refactor often leads to hours of manual file-hunting—or relying on plain LLMs that hallucinate nonexistent files and miss critical callers.

**TrueTrace solves this problem.**

It indexes GitHub repositories into structural knowledge graphs and exposes actionable graph analytics through a **FastAPI backend** and an interactive **React Flow canvas**.

## ✨ Key Features

- 🔍 **Repository Graph Indexing** (`POST /api/analyze-repo`)
  Clones and parses GitHub repositories with Graphify to extract files, symbols, architectural communities, high-degree god nodes, and live open issues.

- 🎯 **Issue-to-Subgraph Tracing** (`POST /api/trace-issue`)
  Maps real GitHub issues directly to root-cause files, multi-hop dependency neighborhoods, and ordered implementation/testing roadmaps.

- 💥 **Blast-Radius & Impact Analysis** (`POST /api/analyze-impact`)
  Computes downstream dependents, 1-hop upstream dependencies, god-node risk flags, affected test files, and `Low` / `Medium` / `High` blast-radius scores.

- 🧭 **Shortest-Path Discovery**
  Finds the exact structural connection between any two symbols or files across the repository graph using `connect_to`.

- 📄 **Inline Source Hydration**
  Automatically reads and attaches numbered code snippets (`line_start` to `line_end`) from the local repository clone directly onto graph nodes.

- 🛡️ **Anti-Hallucination LLM Verification**
  Benchmarks plain LLM file predictions against ground-truth Graphify nodes to identify verified files, hallucinated paths, and missed graph neighbors.

---

## 🧠 How It Uses Graphify

Rather than treating Graphify output as a static dump, TrueTrace leverages its structural primitives across every workflow:

- 🏘️ **Community & God-Node Signals**
  Identifies subsystem clusters and high-degree hub nodes that carry elevated change risk.

- 🔗 **Edge Evidence & Directionality**
  Preserves relationship labels (`DEFINES`, `CALLS`, `IMPORTS`, etc.) and evidence tags (`EXTRACTED` vs. `INFERRED`) to calculate confidence ratios.

- 🌐 **Hop-Bounded Traversal**
  Runs directed and undirected BFS traversals over normalized Graphify snapshots to isolate high-signal subgraphs without overwhelming the UI.

---

## 🛠️ Tech Stack

| Layer                            | Technologies                              |
| :------------------------------- | :---------------------------------------- |
| ⚙️ **Backend**                   | Python 3.12, FastAPI, Pydantic, Uvicorn   |
| 🧠 **Graph & Repo Intelligence** | Graphify CLI, GitHub REST API             |
| 🎨 **Frontend**                  | React, Vite, React Flow (`@xyflow/react`) |
| 🔧 **Tooling**                   | Git, GitHub, PowerShell, VS Code          |

---

## 📂 Project Structure

```text
HO6/
├── backend/
│   ├── app/
│   │   ├── __init__.py
│   │   ├── config.py            # Environment & path settings
│   │   ├── github_service.py    # GitHub issue & repo metadata
│   │   ├── graphify_service.py  # Repository cloning & indexing
│   │   ├── impact_service.py    # Impact, paths & snippet hydration
│   │   ├── main.py              # FastAPI entrypoint & CORS
│   │   ├── models.py            # Pydantic request/response schemas
│   │   ├── roadmap_service.py   # Fix roadmap & LLM comparison
│   │   ├── routes.py            # REST API route definitions
│   │   └── tracer_service.py    # Issue matching & subgraph extraction
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── public/
│   ├── src/
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
├── .gitignore
└── README.md
```

---

## ⚡ Getting Started

Follow these steps to run TrueTrace locally.

### 📋 Prerequisites

Make sure you have the following installed:

- 🐍 Python 3.12+
- 🟢 Node.js 18+ and npm
- 🔧 Git
- 🧠 Graphify CLI installed in your Python environment
- 🔑 GitHub Personal Access Token (`GITHUB_TOKEN`) for higher API rate limits

### 1️⃣ Clone the Repository

```bash
git clone https://github.com/SUYASHADITYA919/HO6.git
cd HO6
```

### 2️⃣ Backend Setup

Navigate to the backend directory:

```bash
cd backend
```

Create a virtual environment:

```bash
python -m venv .venv
```

**Activate the virtual environment:**

\<details> \<summary>🪟 Windows (PowerShell)\</summary>

```powershell
.\.venv\Scripts\Activate.ps1
```

\</details>

\<details> \<summary>🐧 macOS / Linux\</summary>

```bash
source .venv/bin/activate
```

\</details>

**Install dependencies:**

```bash
pip install -r requirements.txt
```

**Configure environment variables:**

Create a `.env` file inside the `backend/` directory:

```bash
GITHUB_TOKEN=your_github_personal_access_token
LLM_API_KEY=your_llm_api_key_if_applicable
```

> ⚠️ Keep your `.env` file private. Never commit API keys or secrets to GitHub.

**Start the FastAPI server:**

```bash
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

\<details>
\<summary>📖 Backend API Documentation\</summary>

Once the server is running, access the interactive Swagger documentation:

[http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)

\</details>

### 3️⃣ Frontend Setup

Open a **new terminal** from the project root:

```bash
cd frontend
npm install
npm run dev
```

🎉 The frontend development server will be available at:

[**http://localhost:5173**](http://localhost:5173)

---

## 🔌 API Endpoints

| Method | Endpoint              | Description                                                           |
| :----: | :-------------------- | :-------------------------------------------------------------------- |
|  `GET` | `/api/health`         | Health check and environment configuration status                     |
| `POST` | `/api/analyze-repo`   | Index a GitHub repository into a Graphify knowledge graph             |
| `POST` | `/api/trace-issue`    | Trace a GitHub issue to relevant files, subgraphs, and a fix roadmap  |
| `POST` | `/api/analyze-impact` | Compute upstream/downstream impact, shortest paths, and code snippets |

### 💡 Example Request

**`POST /api/analyze-impact`**

```json
{
  "repo_id": "pallets__click",
  "target": "PowerShellComplete",
  "connect_to": "test_powershell_format_completion_escapes_help",
  "max_hops": 2
}
```

---

## 👥 Team & Contributors

| Name              | Role                           |    | GitHub                                                                           |
| :---------------- | :----------------------------- | :- | :------------------------------------------------------------------------------- |
| **Suyash Aditya** | Backend & Graph Architecture   |    | [https://github.com/SUYASHADITYA919](https://github.com/SUYASHADITYA919)         |
| Apeksha Prasad    | Frontend & Graph Visualization |    | [https://github.com/apekshaprasad06-del](https://github.com/apekshaprasad06-del) |
| Tangudu Koushal   | Backend & Devops               |    | [https://github.com/koushal37](https://github.com/koushal37)                     |

---

## 📜 License

Built with ❤️ for **HackOdisha 6.0**.

**All rights reserved by the Team Hackiechans.**

---



### 🚀 TrueTrace — Know Your Code Before You Change It.

**Real Code Paths. Zero AI Guesswork.**
