# Installation des mises à jour à distance (une seule fois, sur le VPS)

But : pouvoir déployer DeepWell et PDM depuis DeepWell (Réglages → Administration → Mises à jour), sans console serveur.
À faire **une fois** par quelqu'un qui a le compte `ubuntu` (clé SSH) ou la console KVM de l'espace client OVH.

## Comment ça fonctionne
- DeepWell ne lance aucune commande. Il enregistre une demande.
- Un petit script (`dw-deploy-agent`, compte `julien`) interroge DeepWell en **sortie** (HTTPS) et lance la seule commande déjà autorisée : `sudo deploy-julien <deepwell|pdm> <deploy|rebuild|rollback>`.
- Avant chaque déploiement, DeepWell fait une sauvegarde de sa base, la **vérifie** (intégrité SQLite + nombre de pages) et l'envoie sur Drive si connecté. Si la sauvegarde échoue, rien n'est lancé.
- Aucun port ouvert, aucun accès supplémentaire pour `julien`. Seul le propriétaire (premier compte administrateur) peut cliquer.

## Étapes (compte `ubuntu`)

1. **Première mise à jour à la main** (pour récupérer les nouveaux fichiers) — par Julien :
   ```
   sudo deploy-julien deepwell deploy
   ```

2. **Relire puis installer les scripts** (ils appartiennent à root : relis le contenu avant d'installer, surtout `deploy-julien.sh`) :
   ```
   cd /home/julien/apps/deepwell/serveur
   less deploy-julien.sh
   sudo install -o root -g root -m 755 deploy-julien.sh /usr/local/sbin/deploy-julien
   sudo install -o root -g root -m 755 dw-deploy-agent.py /usr/local/bin/dw-deploy-agent
   sudo install -o root -g root -m 644 dw-deploy-agent.service /etc/systemd/system/dw-deploy-agent.service
   sudo install -d -m 755 /var/lib/deploy-julien
   ```
   (`deploy-julien-check.py` n'a pas changé.)

3. **Vérifier que `julien` a le droit d'utiliser la nouvelle action `rollback`** :
   ```
   sudo -l -U julien
   ```
   La règle doit autoriser `/usr/local/sbin/deploy-julien` avec n'importe quels arguments. Si les actions sont listées une par une, ajouter `rollback`.

4. **Jeton** : dans DeepWell, Réglages → Mises à jour → « Générer le jeton du script » (affiché une seule fois). Puis sur le serveur :
   ```
   read -rsp "Jeton : " T; echo
   printf 'DW_URL=https://deepwell.louisharicuisine.com\nDW_TOKEN=%s\n' "$T" | sudo -u julien tee /home/julien/.dw-deploy.env >/dev/null
   sudo chmod 600 /home/julien/.dw-deploy.env; unset T
   ```

5. **Démarrer le script** :
   ```
   sudo systemctl daemon-reload
   sudo systemctl enable --now dw-deploy-agent
   systemctl status dw-deploy-agent --no-pager
   ```
   Dans DeepWell, la page Mises à jour doit afficher « Script du serveur : connecté » (quelques secondes).

## Si quelque chose ne va pas
- Voir le journal du script : `journalctl -u dw-deploy-agent -n 50 --no-pager`
- Arrêter la fonction : `sudo systemctl disable --now dw-deploy-agent` (les déploiements manuels `sudo deploy-julien …` continuent de marcher).
- Régénérer le jeton dans DeepWell invalide l'ancien.

## Ce que fait le déploiement (script `deploy-julien`, mis à jour)
- `deploy` : revient sur `main`, `git pull --ff-only`, mémorise la version précédente, contrôle le compose, construit, démarre, **vérifie que le service reste démarré** (sinon échec affiché), puis nettoie sans risque (images orphelines, cache de construction de plus de 7 jours — jamais de volume).
- `rollback` : revient à la version mémorisée, reconstruit et redémarre. La base n'est pas touchée (les changements de structure de DeepWell sont additifs : l'ancien code reste compatible).
- La restauration d'une sauvegarde de base reste une opération séparée et volontaire (`npm run restore`, voir Réglages → Sauvegardes).

## Limites à connaître
- Les documents de PDM (volume `annotateur_pdf_documents`) ne sont pas inclus dans la sauvegarde faite par DeepWell.
- Pendant un déploiement de DeepWell, l'application redémarre : la page se reconnecte toute seule et le résultat s'affiche à la fin.
