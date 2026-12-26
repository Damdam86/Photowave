# Format d'échange `geneart-project` — version 1

Format ouvert permettant à un logiciel de généalogie ou de photos d'envoyer à GeneArt (ou à tout service compatible) un **projet d'affiche**. Il est volontairement **minimal** : il ne contient que ce qui sera imprimé.

- Schéma : [`geneart-project-v1.schema.json`](geneart-project-v1.schema.json) (JSON Schema 2020-12)
- Exemples : [`examples/`](examples) — `minimal.json`, `family.json` et le résultat de référence de la mise en cases `family.poster-slots.json`
- Implémentations de référence : `geneart/projectSpec.cjs` (PhotoWave Nexus) et `worker/bridge-spec.mjs` (GeneArt), vérifiées par les **mêmes exemples et les mêmes rejets**.

## Structure

```jsonc
{
  "format": "geneart-project",          // obligatoire, valeur fixe
  "version": 1,                          // obligatoire
  "source": { "app": "PhotoWave Nexus", "version": "0.3.0" },
  "title": "Famille Martin",             // obligatoire, 80 caractères
  "root": "camille",                     // obligatoire : personne de départ, l'affiche remonte ses ancêtres
  "options": { "product": "poster-tree", "model": "circle", "generations": 4, "paper": "A3" },   // suggestions
  "people": [
    { "id": "camille", "given": "Camille", "surname": "Martin", "sex": "F",
      "birth": { "year": 1992, "text": "12 juin 1992", "place": "Lyon" },
      "death": { "year": 2015 }, "living": true, "portrait": "m-camille" }
  ],
  "parents": [ { "child": "camille", "parent": "thomas", "kind": "biological" } ],
  "unions":  [ { "a": "thomas", "b": "claire", "kind": "marriage", "year": 1990 } ],
  "media":   [ { "id": "m-camille", "kind": "portrait", "person": "camille", "mime": "image/jpeg",
                 "bytes": 41230, "sha256": "<64 hex>", "width": 512, "height": 512 } ]
}
```

| Champ | Règles |
|---|---|
| `id` (personne, média) | 1 à 64 caractères `A-Za-z0-9_-`, propre à l'envoi. **N'utilisez pas** d'identifiants internes ou stables de votre base : PhotoWave envoie `p1`, `p2`… |
| `given`, `surname` | 80 caractères au plus, sans caractère de contrôle |
| `sex` | `M`, `F` ou `U`. Sert à placer le père et la mère |
| `birth`, `death` | `year` (1 à 2999), `text` (date saisie, 64), `place` (120). Tous facultatifs |
| `living` | Indication de protection ; GeneArt ne s'en sert pas pour décider |
| `parents[].kind` | `biological` (défaut), `adoptive`, `foster`, `other` |
| `unions[].kind` | `marriage` (défaut), `partnership`, `pacs`, `other` |
| `media` | Portraits uniquement ; JPEG, PNG ou WebP ; 8 Mo au plus ; `sha256` en hexadécimal minuscule ; un seul par personne |

Limites : 5 000 personnes, 10 000 liens de filiation, 5 000 unions, 300 médias, 2 Mo de JSON.

### Règles de cohérence (vérifiées par le validateur, pas par le schéma)

Identifiants uniques ; `root`, `parents`, `unions`, `media[].person` et `people[].portrait` renvoient à des éléments existants ; une personne n'est ni son propre parent ni son propre conjoint ; **aucun cycle de filiation** ; 4 parents au plus par personne ; un lien de filiation n'apparaît qu'une fois.

### Strictness

Tout champ non prévu est **refusé** : cela empêche d'envoyer par erreur des notes, des chemins de fichiers ou des identifiants. Ajouter un champ demande une nouvelle version majeure.

## Mise en cases d'affiche

Les affiches d'arbre ont 127 cases en « tas » : case `0` = la personne de départ, père de la case `i` en `2i+1`, mère en `2i+2` (2 à 7 générations : `2^g − 1` cases utilisées).

1. Pour chaque personne, on retient au plus deux parents : les parents `biological` d'abord, puis `adoptive`, `foster`, `other` ; à rang égal, l'ordre des liens.
2. Si l'un est `M` et l'autre pas, `M` prend la case du père ; si l'un est `F` et l'autre pas, `F` prend celle de la mère ; sinon l'ordre des liens décide. Un seul parent : `F` → case mère, sinon case père.
3. Une personne qui apparaît deux fois dans une même branche (cycle) n'est pas répétée.
4. Les années viennent de `year`, à défaut du premier nombre de 3 à 4 chiffres de `text`.

## Protection des personnes vivantes (côté émetteur)

Le format permet de ne transmettre que l'année, des initiales, ou de masquer les dates. PhotoWave Nexus : année seule et pas de lieu pour les personnes vivantes ou possiblement vivantes (sans décès connu et nées il y a moins de 110 ans) ; prénoms réduits à l'initiale et dates masquées sur option.

## Évolutions

Versions mineures : valeurs d'énumérations supplémentaires ne sont **pas** permises sans changement de `version`. Un récepteur refuse toute version qu'il ne connaît pas.
