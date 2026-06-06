#!/usr/bin/env bash
set -euo pipefail

ELASTICSEARCH_URL="${ELASTICSEARCH_URL:-http://127.0.0.1:9200}"

echo "Waiting for Elasticsearch at ${ELASTICSEARCH_URL}..."
for i in $(seq 1 60); do
  if curl -sf "${ELASTICSEARCH_URL}/_cluster/health" >/dev/null; then
    break
  fi
  if [ "$i" -eq 60 ]; then
    echo "Elasticsearch did not become ready in time." >&2
    exit 1
  fi
  sleep 2
done

echo "Creating index 'map'..."
curl -sf -X PUT "${ELASTICSEARCH_URL}/map" \
  -H 'Content-Type: application/json' \
  -d '{}' || true

echo "Applying mapping for thermals..."
curl -sf -X PUT "${ELASTICSEARCH_URL}/map/_mapping/thermals" \
  -H 'Content-Type: application/json' \
  -d '{
  "thermals": {
    "properties": {
      "properties": {
        "properties": {
          "pilot": {
            "type": "keyword"
          },
          "club": {
            "type": "text"
          },
          "velocity": {
            "type": "float"
          }
        }
      },
      "geometry": {
        "properties": {
          "coordinates": {
            "type": "geo_point"
          }
        }
      }
    }
  }
}'

echo
echo "Elasticsearch is ready."
curl -sf "${ELASTICSEARCH_URL}/map/_mapping/thermals?pretty"
