"""Subida a YouTube (YouTube Data API v3, cuota gratuita ~6 subidas/día).

AVISO: los vídeos subidos por API desde un proyecto sin auditar quedan BLOQUEADOS EN PRIVADO.
Para publicarlos hay que pasar la auditoría de cumplimiento de la API (gratuita). Mientras tanto,
sube a privado y cambia la visibilidad a mano en Studio, o sube el MP4 desde Studio directamente.
Requiere: pip install google-api-python-client google-auth-oauthlib  y un client_secret.json (OAuth).
No probado contra la API real en esta versión.
"""
from __future__ import annotations

import json
from pathlib import Path

SCOPES = ["https://www.googleapis.com/auth/youtube.upload",
          "https://www.googleapis.com/auth/youtube.force-ssl"]


def upload(run_dir: Path, publish_at: str | None = None, privacy: str = "private"):
    meta = json.loads((run_dir / "metadata.json").read_text(encoding="utf-8"))
    if meta["is_sample"]:
        raise SystemExit("Rechazado: el vídeo usa DATOS DE EJEMPLO.")
    if not (run_dir / "APPROVED").exists():
        raise SystemExit("Rechazado: falta la aprobación humana (`finpipe approve`).")

    from google.auth.transport.requests import Request
    from google.oauth2.credentials import Credentials
    from google_auth_oauthlib.flow import InstalledAppFlow
    from googleapiclient.discovery import build
    from googleapiclient.http import MediaFileUpload

    token = Path("token.json")
    creds = Credentials.from_authorized_user_file(token, SCOPES) if token.exists() else None
    if not creds or not creds.valid:
        if creds and creds.expired and creds.refresh_token:
            creds.refresh(Request())
        else:
            creds = InstalledAppFlow.from_client_secrets_file("client_secret.json", SCOPES).run_local_server(port=0)
        token.write_text(creds.to_json())
    yt = build("youtube", "v3", credentials=creds)

    status = {"privacyStatus": privacy, "selfDeclaredMadeForKids": False,
              "containsSyntheticMedia": True}  # voz sintética: declarar contenido alterado/sintético
    if publish_at:
        status.update(privacyStatus="private", publishAt=publish_at)
    body = {"snippet": {"title": meta["title"], "description": meta["description"],
                        "tags": meta["tags"], "categoryId": "27",
                        "defaultLanguage": meta["lang"]},
            "status": status}
    req = yt.videos().insert(part="snippet,status", body=body,
                             media_body=MediaFileUpload(str(run_dir / "video.mp4"), resumable=True))
    resp = None
    while resp is None:
        st, resp = req.next_chunk()
        if st:
            print(f"Subiendo… {int(st.progress() * 100)} %")
    vid = resp["id"]
    yt.thumbnails().set(videoId=vid, media_body=MediaFileUpload(str(run_dir / "thumbnail.png"))).execute()
    yt.captions().insert(part="snippet", body={"snippet": {"videoId": vid, "language": meta["lang"], "name": "Subtítulos"}},
                         media_body=MediaFileUpload(str(run_dir / "subtitles.srt"))).execute()
    print(f"Subido: https://youtu.be/{vid}  (visibilidad: {status['privacyStatus']})")
