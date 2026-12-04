import os 
import subprocess

import modal 


APP_NAME = "chatbot-upj"

BASE_MODEL = "Qwen/Qwen3-14B"

ADAPTER_REPO = (
    "Ghvr/qwen3-14b-upj-public-information-data"
)

BASE_MODEL_API_NAME = "qwen3-14b-base"
ADAPTER_API_NAME = "upj-chatbot"

VLLM_PORT = 8000

MAX_LORA_RANK = 64

MINUTES = 60

vllm_image = (
    modal.Image.from_registry(
        "nvidia/cuda:12.9.0-devel-ubuntu22.04",
        add_python="3.11",
    ).entrypoint([])
    .uv_pip_install(
        "vllm==0.21.0",
        "transformers==5.8.1",
        "huggingface_hub[hx_xet]",
    )
    .env(
        {
            "HF_XET_HIGH_PERFORMANCE_MODE": "1",
            "VLLM_LOG_STATS_INTERVAL": "5",
        }
    )
)

# Defining cache volumes for huggingface and vllm to persist model weights and other data across sessions. 
# This helps in reducing the time taken to load models and improves performance by avoiding repeated downloads.
hf_cache = modal.Volume.from_name(
    "huggingface-cache",
    create_if_missing=True
)

vllm_cache = modal.Volume.from_name(
    "vllm-cache",
    create_if_missing=True
)

app = modal.App(APP_NAME) 

@app.server (
    image=vllm_image,

    gpu="L40S:1",

    port=VLLM_PORT,

    startup_timeout=20 * MINUTES,

    scaledown_window=5 * MINUTES,

    target_concurrency=4,

    unauthenticated=True,

    min_containers=0,
    max_containers=1,

    secrets=[
        modal.Secret.from_name("vllm-secret"),
    ],

    volumes={
        "/root/.cache/huggingface": hf_cache,
        "/root/.cache/vllm": vllm_cache,
    },
)

class ModelServer:
    @modal.enter()
    def start(self):
        # Start the vLLM server with the specified parameters
        api_key = os.environ["VLLM_API_KEY"]

        command_key = [
            "vllm",
            "serve",
            BASE_MODEL,

            "--host",
            "0.0.0.0",

            "--port",
            str(VLLM_PORT),

            "--served-model-name",
            BASE_MODEL_API_NAME,

            "--api-key",
            api_key,

            # Allow cross-origin bearer-token requests without cookie credentials.
            # Replace "*" with trusted frontend origins for production.
            "--allowed-origins",
            '["*"]',

            "--allowed-methods",
            '["GET", "POST", "OPTIONS"]',

            "--allowed-headers",
            '["Authorization", "Content-Type"]',

            "--no-allow-credentials",

            "--enable-lora",

            "--lora-modules",
            f"{ADAPTER_API_NAME}={ADAPTER_REPO}",

            "--max-loras",
            "1",

            "--max-lora-rank",
            str(MAX_LORA_RANK),

            "--max-model-len",
            # Qwen NFC-normalizes input; leave room for 2,000 Unicode characters plus template/output.
            "32768",

            "--max-num-seqs",
            "4",

            "--gpu-memory-utilization",
            "0.90",

            "--dtype",
            "bfloat16",

            "--uvicorn-log-level",
            "info",
        ]

        print("Starting vllm server...")
        print("Base model:", BASE_MODEL)
        print("Adapter repository:", ADAPTER_REPO)

        self.process = subprocess.Popen(command_key)
    @modal.exit()

    def stop(self):
        if hasattr(self, "process"):
            print("Stopping vllm server...")
            self.process.terminate()
            print("vllm server stopped.")