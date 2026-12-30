#!/bin/bash
# Mise à jour des applications de Julien (PDM et DeepWell) sur le serveur.
# Installé dans /usr/local/sbin/deploy-julien (propriétaire root) ; Julien le lance avec : sudo deploy-julien <appli> <action>
# Il ne donne accès qu'à ces deux applis : le fichier compose est vérifié avant chaque lancement.
set -euo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

APP="${1:-}"; ACTION="${2:-deploy}"
USER_APP=julien
BASE=/home/julien/apps
case "$APP" in
  pdm)      DIR="$BASE/pdm";      SVC=pdf;      HOST_OK="pdm.louisharicuisine.com";      VOL_OK="annotateur_pdf_documents" ;;
  deepwell) DIR="$BASE/deepwell"; SVC=deepwell; HOST_OK="deepwell.louisharicuisine.com"; VOL_OK="deepwell_data" ;;
  *) echo "Usage : sudo deploy-julien <pdm|deepwell> <deploy|rebuild|rollback|status|logs|restart>"; exit 1 ;;
esac
case "$ACTION" in deploy|rebuild|rollback|status|logs|restart) ;; *) echo "Action inconnue : $ACTION (deploy, rebuild, rollback, status, logs, restart)"; exit 1 ;; esac
STATE=/var/lib/deploy-julien; mkdir -p "$STATE"; chmod 755 "$STATE"   # version précédente de chaque appli (lisible par le script de mise à jour à distance)
[ -d "$DIR" ] || { echo "Dossier introuvable : $DIR"; exit 1; }
cd "$DIR"

# état de la machine, écrit dans le journal du déploiement : permet de voir ce qui sature (processeur, mémoire, disque) avant / après la construction
snap() {
  echo "-- $1 : $(uptime | sed 's/.*load average/charge/') | mémoire utilisée $(free -m | awk '/^Mem:/{printf "%s/%s Mo", $3, $2}') | échange $(free -m | awk '/^Swap:/{printf "%s Mo", $3}') | disque $(df -h / | awk 'NR==2{print $5}') | $(nproc) cœurs"
  docker stats --no-stream --format '   {{.Name}} : processeur {{.CPUPerc}}, mémoire {{.MemUsage}}' 2>/dev/null | sort -t: -k3 -r | head -6 || true
}
preparer() {  # fichier compose résolu, figé et lisible par root seulement : le contrôle porte sur le fichier réellement lancé
  TMP=$(mktemp /root/compose-XXXXXX); chmod 600 "$TMP"; trap 'rm -f "$TMP" "$TMP.json"' EXIT
  docker compose -p "$APP" config > "$TMP"
  docker compose -p "$APP" -f "$TMP" config --format json > "$TMP.json"
  APP_DIR="$DIR" HOST_OK="$HOST_OK" VOL_OK="$VOL_OK" python3 /usr/local/sbin/deploy-julien-check.py "$TMP.json"
}

case "$ACTION" in
  status)  docker compose -p "$APP" ps ;;
  logs)    docker compose -p "$APP" logs --tail 100 "$SVC" ;;
  restart) docker compose -p "$APP" restart "$SVC" ;;
  deploy|rebuild|rollback)
    G() { runuser -u "$USER_APP" -- git -C "$DIR" "$@"; }
    if [ "$ACTION" = rollback ]; then
      PREV=$(cat "$STATE/$APP.prev" 2>/dev/null || true)
      [[ "$PREV" =~ ^[0-9a-f]{40}$ ]] || { echo "Aucune version précédente enregistrée pour $APP : retour arrière impossible."; exit 1; }
      echo "== Retour à la version précédente ($PREV)"; G checkout -q --detach "$PREV"
    else
      BEFORE=$(G rev-parse HEAD)
      echo "== Récupération du code (git pull)"; G checkout -q main; G pull --ff-only
      AFTER=$(G rev-parse HEAD)
      if [ "$BEFORE" != "$AFTER" ]; then echo "$BEFORE" > "$STATE/$APP.prev"; chmod 644 "$STATE/$APP.prev"; fi   # mémorise la version à restaurer en cas de problème
    fi
    preparer
    T0=$SECONDS; snap "avant la construction"
    if [ "$ACTION" = rebuild ]; then echo "== Construction sans cache"; docker compose -p "$APP" -f "$TMP" build --no-cache; docker compose -p "$APP" -f "$TMP" up -d
    else echo "== Construction et démarrage"; docker compose -p "$APP" -f "$TMP" up -d --build; fi
    echo "== Construction et démarrage terminés en $((SECONDS - T0)) s"; snap "après la construction"
    docker compose -p "$APP" -f "$TMP" ps
    # vérification : le conteneur doit rester démarré (pas de boucle de redémarrage) ; sinon le déploiement est déclaré en échec
    echo "== Vérification du démarrage"; sleep 8
    CID=$(docker compose -p "$APP" -f "$TMP" ps -q "$SVC")
    R1=$(docker inspect -f '{{.RestartCount}}' "$CID" 2>/dev/null || echo x); sleep 8
    ST=$(docker inspect -f '{{.State.Running}} {{.RestartCount}}' "$CID" 2>/dev/null || echo "false x")
    if [ "$ST" != "true $R1" ]; then echo "ÉCHEC : le service ne démarre pas correctement ($ST). Utilisez « Revenir en arrière »."; docker compose -p "$APP" -f "$TMP" logs --tail 30 "$SVC" || true; exit 1; fi
    echo "Service démarré : OK"
    # ménage sans risque pour les données : images orphelines et cache de construction de plus de 7 jours. Jamais de volume (pas de « prune --volumes »).
    docker image prune -f >/dev/null 2>&1 || true
    docker builder prune -f --filter until=168h >/dev/null 2>&1 || true
    echo "HEAD=$(G rev-parse HEAD)" ;;
esac
