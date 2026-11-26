# Backups Postgres → Cloudflare R2

Service Railway séparé : `pg_dump` quotidien, chiffrement optionnel, envoi
vers un bucket R2 dédié, rotation (30 jours de quotidiens, 12 mois de
mensuels).

## Mise en place (une fois)

1. **R2** : créer un bucket dédié (ex. `bruja-backups`, pas celui des
   images) et un jeton API R2 limité à ce bucket (Object Read & Write).
2. **Railway** : *New → GitHub Repo* (ce dépôt) → Settings du nouveau service :
   - Root Directory : `backup`
   - Cron Schedule : `0 2 * * *` (UTC, soit 03h/04h en Italie)
   - Restart policy : *Never* (c'est un job, il doit se terminer)
3. Variables du service :

   | Variable | Valeur |
   |---|---|
   | `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (URL interne) |
   | `BACKUP_S3_BUCKET` | `bruja-backups` |
   | `BACKUP_S3_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` |
   | `BACKUP_S3_ACCESS_KEY_ID` / `BACKUP_S3_SECRET_ACCESS_KEY` | jeton R2 |
   | `BACKUP_PASSPHRASE` | phrase longue aléatoire — **à copier aussi dans un gestionnaire de mots de passe** |
   | `BACKUP_HEARTBEAT_URL` | (optionnel) URL de ping healthchecks.io : alerte si aucun backup n'arrive |

4. Lancer un premier run manuel (*Deploy* du service) et vérifier le fichier
   dans `daily/`.

## Restauration

```bash
# 1. télécharger (avec les identifiants R2 en variables d'environnement)
aws s3 cp s3://bruja-backups/daily/medusa-<date>.dump.enc . \
  --endpoint-url https://<account-id>.r2.cloudflarestorage.com

# 2. déchiffrer (si BACKUP_PASSPHRASE était défini)
openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE \
  -in medusa-<date>.dump.enc -out medusa.dump

# 3. restaurer dans une base VIDE (jamais directement sur la production)
createdb medusa_restore
pg_restore --no-owner --no-acl -d medusa_restore medusa.dump
```

Pour tester sans risque : pointer un Medusa local (`DATABASE_URL`) sur
`medusa_restore` et vérifier que les produits et commandes s'affichent.
**Refaire ce test chaque trimestre.**

## Notes

- La version de `postgres:18-alpine` (Dockerfile) doit rester alignée sur
  celle de la base Railway (18.x aujourd'hui).
- Les dumps manuels locaux restent dans `backups/` (ignoré par Git).
- Hors base : activer le *versioning* sur le bucket d'images, et garder les
  variables d'environnement Railway (JWT_SECRET, COOKIE_SECRET, Stripe…)
  dans un gestionnaire de mots de passe.
