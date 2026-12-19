# 🚤 Retro Tull

🇬🇧 [English](README.md) · 🇫🇷 **Français**

Application web temps réel pour animer une rétrospective d’équipe à distance. Les participants rejoignent la partie avec un lien ou un code, sans compte.

🌍 L’application est en français et en anglais. Chacun choisit sa langue avec le bouton FR / EN. L’animateur choisit la langue du mot mystère.

## 🗺️ Déroulé

1. 🎲 **Ice breaker**, au choix de l’animateur :
   - 🔤 **Jeu de mots** : un mot secret de 5 à 8 lettres, le même pour tous, en 7 essais, avec un podium.
   - 🚗 **Chaos en ville** : arène multijoueur vue du ciel, dans le style des jeux d’action des années 90. La ville est sur une île, avec une promenade en bois, des plages, un port et des jet-skis. S’en prendre aux passants, voler une voiture ou attaquer la police lance la police à tes trousses. Le joueur qui fait le plus de KO gagne.
2. ✍️ **Écriture** : chacun pose ses tickets sur un canvas infini, découpé en zones selon un thème (Speed boat, Montgolfière ou Fusée). Les tickets restent cachés aux autres.
3. 🎡 **Exposition** : une roue tire la personne suivante, dont les tickets se retournent. L’animateur peut regrouper les tickets en piles.
4. 📊 **Tri** : vote par réactions, avec un classement en direct.
5. 🎯 **Plan d’action** : l’animateur saisit les actions, avec un porteur et une échéance.
6. 🎰 **Prochain animateur** : tirage au sort parmi les participants, sauf l’animateur actuel.
7. 🏁 **Fin** : export zip avec une capture de chaque étape, un résumé `resume.md` et les données `retro.json`.

👑 La personne qui crée la partie est l’animateur. Elle fait passer les étapes, lance un minuteur visible par tous et peut retirer un participant. Un participant qui recharge la page revient dans la partie.

## 🚀 Démarrer

Prérequis : Node 24. La version exacte est figée dans `mise.toml` pour [mise](https://mise.jdx.dev).

```bash
mise install
mise run install   # dépendances npm
mise run start     # serveur sur http://127.0.0.1:3000
mise run test      # tests unitaires
```

Le serveur écoute uniquement sur `127.0.0.1`. Pour accueillir des participants à distance, il faut l’exposer derrière un tunnel ou un reverse proxy en HTTPS. Les domaines ngrok sont acceptés par défaut. Ajoute les autres domaines dans la variable `ALLOWED_HOSTS` (liste séparée par des virgules).

Variables d’environnement : `PORT` (3000 par défaut, le port suivant est pris s’il est occupé) et `ALLOWED_HOSTS`.

## 🔒 Sécurité

- Liste blanche du header `Host` contre le DNS rebinding, et contrôle de l’`Origin` du WebSocket.
- Chaque message est validé par un schéma strict (zod), avec des tailles maximales et une limite de débit par connexion.
- Chaque participant reçoit un secret aléatoire. Les actions de l’animateur sont vérifiées côté serveur.
- Le mot secret et les tickets non révélés ne quittent pas le serveur avant leur révélation.
- Les en-têtes de sécurité passent par helmet, avec une CSP. Les bibliothèques front sont servies localement, sans CDN.

## ⚠️ Limites

- L’état des parties vit dans un seul processus : une seule instance du serveur à la fois. Les parties sont sauvegardées dans `data/` et supprimées après 24 h d’inactivité.
- 20 parties, 30 participants par partie et 40 tickets par personne au maximum.
- Deux langues seulement : français et anglais.
- Vue compile les templates dans le navigateur, ce qui impose `'unsafe-eval'` dans la CSP. `v-html` n’est jamais utilisé.

## 🧱 Stack

Node, Express, Socket.IO et zod côté serveur. Vue 3 sans étape de build côté navigateur.

```
server/   HTTP, WebSocket, règles des parties, validation, dictionnaire, export
shared/   code partagé serveur / navigateur (thèmes, carte de l’arène)
public/   interface (Vue 3), sons
test/     tests unitaires (node --test)
```

## 🙏 Crédits

Les graphismes sont dessinés par le code (Canvas 2D et SVG). Les bruitages enregistrés sont sous licence CC0, avec leurs sources listées dans `public/sfx/CREDITS.md`. Les autres sons sont synthétisés avec WebAudio.
