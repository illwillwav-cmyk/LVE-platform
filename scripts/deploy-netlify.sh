#!/bin/sh
# Deploys to Netlify from a temporary copy outside this repository.
# Why: this repository's root is the home folder, and the Netlify tool looks for the built
# server code under the repository root, finds none, and publishes a site that answers 404.
set -e
cd "$(dirname "$0")/.."
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
cp -Rc . "$TMP/app"
cd "$TMP/app"
# Local env files must not ship: Next loads them in the server function as fallbacks for unset Netlify vars.
rm -f .env .env.local .env.*.local .env.development* .env.production*
rm -rf .next .netlify/functions .netlify/functions-internal .netlify/edge-functions .netlify/edge-functions-dist
npx -y netlify-cli@27.19.0 deploy --build --prod 2>&1 | tee "$TMP/deploy.log"
# The deploy is only good if the server function went up with it.
grep -Eq "Deploying .* [0-9]+ functions? " "$TMP/deploy.log" || { echo "WARNING: no server function was uploaded; the site will answer 404."; exit 1; }
