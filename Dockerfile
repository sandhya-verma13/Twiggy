FROM python:3.12.13-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend backend
COPY genie_agent genie_agent
COPY mcp_server mcp_server
COPY datasets datasets
COPY scripts scripts
COPY evaluations evaluations
COPY tests tests
USER 10001
CMD ["uvicorn","backend.main:app","--host","0.0.0.0","--port","8000"]
