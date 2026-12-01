#!/usr/bin/env python3
"""Manually compare two provider routes with the same real DevDay video.

Run from the repository root, using already-authorized credentials:
    python3 scripts/uvai/provider_smoke_tests.py vertex --project YOUR_PROJECT_ID
    python3 scripts/uvai/provider_smoke_tests.py perplexity

Each invocation can bill for one provider call. No automatic retries, searches,
deployment or UVAI writes. HTTP 200 alone is not a pass: match both reported
timestamps and details against the footage. Do not print or paste credentials.
"""
import argparse, json, os, subprocess, sys, urllib.error, urllib.parse, urllib.request

VIDEO = "https://www.youtube.com/watch?v=pIW_8VyvCuQ"
PROMPT = ("Analyze only attached audio and frames, not page metadata or captions. "
          "Return JSON with visual_only and spoken_only, each with a timestamp_seconds and a "
          "specific observed detail. A visual_only item must not be inferable from the audio. "
          "If you cannot access either modality, return null for that item. Do not guess.")

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def post(url, headers, body):
    req = urllib.request.Request(url, data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json", **headers})
    try:
        with urllib.request.build_opener(NoRedirect).open(req, timeout=95) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, {"error": e.read(8192).decode(errors="replace")}
    except (urllib.error.URLError, TimeoutError, ValueError) as e:
        return None, {"error": str(e), "delivery": "unknown; do not retry automatically"}

def main():
    p = argparse.ArgumentParser()
    p.add_argument("provider", choices=("vertex", "perplexity"))
    p.add_argument("--project", help="Existing authorized Vertex project ID")
    p.add_argument("--vertex-model", default="gemini-3.8-flash")
    p.add_argument("--perplexity-video", default=VIDEO,
                   help="Use watch URL first; permissioned direct MP4 only as a separate control")
    a = p.parse_args()
    if a.provider == "vertex":
        if not a.project:
            p.error("--project is required for Vertex")
        try:
            token = subprocess.check_output(
                ["gcloud", "auth", "application-default", "print-access-token"],
                text=True, stderr=subprocess.DEVNULL, timeout=20).strip()
        except (OSError, subprocess.SubprocessError):
            sys.exit("Vertex authorization unavailable; no video request sent.")
        if not token:
            sys.exit("Vertex authorization unavailable; no video request sent.")
        project, model = map(lambda s: urllib.parse.quote(s, safe=""), (a.project, a.vertex_model))
        url = ("https://aiplatform.googleapis.com/v1/projects/" + project
               + "/locations/global/publishers/google/models/" + model + ":generateContent")
        headers = {"Authorization": "Bearer " + token, "x-goog-user-project": a.project}
        body = {"contents": [{"role": "user", "parts": [
            {"fileData": {"fileUri": VIDEO, "mimeType": "video/mp4"}},
            {"text": PROMPT}]}],
            "generationConfig": {"maxOutputTokens": 512, "responseMimeType": "application/json"}}
    else:
        key = os.environ.get("PERPLEXITY_API_KEY", "")
        if not key:
            sys.exit("Perplexity key not available in the runtime; no video request sent.")
        if urllib.parse.urlsplit(a.perplexity_video).scheme != "https":
            p.error("--perplexity-video must use HTTPS")
        url = "https://api.perplexity.ai/orchestrator/v1/responses"
        headers = {"Authorization": "Bearer " + key}
        body = {"model": "google/gemini-3.8-flash", "max_output_tokens": 512,
                "input": [{"role": "user", "content": [
                    {"type": "input_video", "video_url": a.perplexity_video},
                    {"type": "input_text", "text": PROMPT}]}]}
    status, result = post(url, headers, body)
    for secret in (headers["Authorization"][7:],):
        output = json.dumps({"provider": a.provider, "http_status": status, "response": result},
                            indent=2, ensure_ascii=False).replace(secret, "[REDACTED]")
    print(output)
    return 0 if status == 200 else 1

if __name__ == "__main__":
    sys.exit(main())
