#!/usr/bin/env bash
# One-time setup of the GCP VM (Debian or Ubuntu, about 8 GB RAM, K-R08).
# Installs Docker from Docker's own repository and starts the stack.
set -euo pipefail

if ! command -v docker >/dev/null; then
  sudo apt-get update
  sudo apt-get install -y ca-certificates curl gnupg
  sudo install -m 0755 -d /etc/apt/keyrings
  . /etc/os-release
  curl -fsSL "https://download.docker.com/linux/${ID}/gpg" | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/${ID} ${VERSION_CODENAME} stable" \
    | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
  sudo apt-get update
  sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
  sudo usermod -aG docker "$USER"
  echo "Docker installed. Log out and in again, then run this script once more."
  exit 0
fi

cd "$(dirname "$0")/.."
test -f .env || { echo "Create infra/.env from .env.example first."; exit 1; }

docker compose pull
# First run only: prepare the Chatwoot database.
if ! docker compose run --rm chatwoot bundle exec rails runner 'exit(ActiveRecord::Base.connection.table_exists?("accounts") ? 0 : 1)' >/dev/null 2>&1; then
  docker compose run --rm chatwoot bundle exec rails db:chatwoot_prepare
fi
docker compose up -d
docker compose ps
