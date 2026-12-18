FROM python:3.11-slim

WORKDIR /app

# Install minimal system dependencies for Pillow / ONNX Runtime / curl
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# Install python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy backend source code and YOLO ONNX model
COPY . .

# Ensure storage directories exist
RUN mkdir -p /app/uploads /app/data /app/models

EXPOSE 8000

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
