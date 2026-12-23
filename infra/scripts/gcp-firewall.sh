#!/usr/bin/env bash
# VM firewall (M-R10): only 80 and 443 from the internet; SSH only from team addresses.
# Usage: TEAM_IPS="203.0.113.10/32,198.51.100.7/32" NETWORK=default ./gcp-firewall.sh
set -euo pipefail
NETWORK="${NETWORK:-default}"
: "${TEAM_IPS:?Set TEAM_IPS to the team's public IP ranges}"

gcloud compute firewall-rules create clinicdesk-web \
  --network "$NETWORK" --direction INGRESS --action ALLOW \
  --rules tcp:80,tcp:443 --source-ranges 0.0.0.0/0 --target-tags clinicdesk || true

gcloud compute firewall-rules create clinicdesk-ssh-team \
  --network "$NETWORK" --direction INGRESS --action ALLOW \
  --rules tcp:22 --source-ranges "$TEAM_IPS" --target-tags clinicdesk || true

# Remove the default rule that opens SSH to everyone, if present.
gcloud compute firewall-rules delete default-allow-ssh --quiet || true
gcloud compute firewall-rules delete default-allow-rdp --quiet || true
echo "Add the network tag 'clinicdesk' to the VM. Then run 'nmap -Pn <VM IP>' from outside (M-T10)."
