.PHONY: help up down logs test migrate lint

help:
	@echo "Available commands:"
	@echo "  make up       - Start services via Docker Compose (Week 3)"
	@echo "  make down     - Stop services via Docker Compose"
	@echo "  make logs     - Tail Docker Compose logs"
	@echo "  make test     - Run backend pytest and frontend/Playwright tests"
	@echo "  make migrate  - Apply Alembic database migrations"
	@echo "  make lint     - Run ruff (Python) and frontend linter"

up:
	docker compose up --build -d

down:
	docker compose down

logs:
	docker compose logs -f

test:
	cd backend-fastapi && python -m pytest
	npm test
	npm run test:e2e

migrate:
	cd backend-fastapi && alembic upgrade head

lint:
	ruff check backend-fastapi/
	npm run lint
