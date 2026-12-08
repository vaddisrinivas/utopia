# Flagship research: Recipes

Apps: A = `food.utopia.json` (recipes with photo, typed ingredients, Markdown steps, kcal, serving scaling and cook mode with timer; search and meal-type chips; Wikibooks Cookbook search; pantry with use-by dates; shopping list; weekly meal plan; "what can I make tonight" via AI); B = `healthy-recipes.utopia.json` (recipes with a separate ingredients list, kcal and protein; scaling, cook mode, tried; Recipes / Plan / Shop / Ideas tabs; meal plan by day; shopping list from a recipe; Wikibooks search; AI ideas from Food's pantry and an AI week plan).

Method: re-checked Dec 2026 on each rival's own store page or site (one source each). Three of the first nine were dropped: Yummly closed in Dec 2024, Mealime closed in Oct 2026, and no Fond recipe app could be found. Recipe Keeper, Crouton, Mela and BigOven replaced them. A feature counts when the page shows it; "k" gaps (page silent, general knowledge) are mostly SuperCook and Mela. The Allrecipes listing returned 404, so its row rests on search snippets of that listing (weak). Marks: Has / Can (today's blocks) / Needs (new block). Sync and CSV export are shell features (Has).

## Top 10 rivals

| # | Rival | Platforms | Source |
|---|---|---|---|
| 1 | Paprika | iOS, Android, macOS, Windows | https://apps.apple.com/us/app/paprika-recipe-manager-v4/id1303222628?mt=12 |
| 2 | Plan to Eat | web, iOS, Android | https://www.plantoeat.com/ |
| 3 | Samsung Food | iOS, Android, web | https://apps.apple.com/us/app/samsung-food-meal-planner/id1133637674 |
| 4 | Eat This Much | web, iOS, Android | https://www.eatthismuch.com/ |
| 5 | SuperCook | web, iOS, Android | https://apps.apple.com/us/app/supercook-recipe-by-ingredient/id1477747816 |
| 6 | Allrecipes Dinner Spinner | iOS, Android | https://play.google.com/store/apps/details?id=com.allrecipes.spinner.free |
| 7 | Recipe Keeper | iOS, Android, Windows, web | https://recipekeeperonline.com/ |
| 8 | Crouton | iOS, macOS | https://apps.apple.com/us/app/crouton-recipe-manager/id1461650987 |
| 9 | Mela | iOS, macOS | https://mela.recipes/ |
| 10 | BigOven | iOS, Android, web | https://www.bigoven.com/ |

## Common features (3+ rivals)

| Feature | # | Rivals | A | B | Block if Needs |
|---|---|---|---|---|---|
| Search and filter | 10 | all | Has (search, type chips) | Has (search, type and diet chips) | |
| Photos on recipes | 10 | all | Has | Has | |
| Shopping list from recipes | 10 | all | Has | Has | |
| Sync across devices | 10 | all | Has (shell) | Has (shell) | |
| Recipe collection with ingredients and steps | 9 | all but 5 | Has | Has | |
| Import a recipe from a web page | 8 | 1,2,3,4,7,8,9,10 | Needs | Needs | Web recipe import |
| Meal planner by day | 8 | 1,2,3,4,7,8,9,10 | Has | Has | |
| AI suggestions / auto meal plan | 7 | 3,4,5,6,7,8,10 | Has (from pantry) | Has (from pantry, week plan) | |
| Nutrition info | 6 | 1,2,3,4,6,10 | Has (kcal) | Has (kcal, protein) | |
| Scan a recipe from a photo or book (OCR) | 6 | 1,2,7,8,9,10 | Needs | Needs | OCR |
| Large recipe catalog | 5 | 3,4,5,6,10 | Has (Wikibooks Cookbook) | Has (Wikibooks Cookbook) | |
| Timers / cook mode | 5 | 1,3,6,8,9 | Has (timer, screen awake) | Has (timer, screen awake) | |
| Share recipes and lists | 5 | 2,3,7,8,9 | Has (share sheet, `shares`) | Has (share sheet, `shares`) | |
| Scale servings | 4 | 1,3,7,8 | Has | Has | |
| Pantry / inventory | 4 | 1,3,4,5 | Has | Has (reads Food's pantry) | |

Not counted: unit conversion (part of the scaling row at 1 and 8; not built), shared household lists (Shared spaces, Y13). Pairing for the orchestrator: both apps could add to `grocery-run/items` once Grocery Run declares `shares` (it does not today, so no `uses` was declared).

## Coverage (15 common)

- Before (old 10-row table, 9 rivals): A Has 5/10 = 50%, reachable 80%; B Has 2/10 = 20%, reachable 80%.
- A: Has 13/15 = 87%; doable (Has + Can) 13/13 = 100%; Needs 2.
- B: Has 13/15 = 87%; doable 13/13 = 100%; Needs 2.
- Needs: Web recipe import, OCR.
