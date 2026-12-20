# Recipes (verified apps: each JSON below passes `check()`; copy the shape, rename the domain)

Read this after SKILL.md. Run `./validate app.utopia.json` after every change: it prints a coded hint `[D-...]` for what is missing. Fix every hint that applies to requirements.md, run again, stop when none are left.

## The loop
0. Plan first, in one line each: (a) the kinds of thing in requirements.md that have their own details (a "customer" with a phone, a "job" with a price): each is its OWN list, and a row that belongs to another kind of thing holds that row's `id` with a relation; (b) every rule the text states ("can't", "must", "needs", "only", "at most", "no duplicates"): each becomes a `model` rule or a state move; (c) anything over time (status, due, remind, every): states and a schedule; (d) anything counted or summed: `computed`; (e) a game: a `Game` component.
1. Write the whole app (all lists, all screens, every action wired to a button).
2. `./validate app.utopia.json`. Read EVERY line. Hints are about what the requirements usually need: relations, rules, states, reminders, totals, sharing, games.
3. Fix, re-run. Never stop on a hint that applies to requirements.md.

## Relations, rules, states, totals, reminders (one app: "Repair Shop")
- Relation: a field of type `"id"` in `lists` + `model.<list>.relations.<field>` `{"to","kind","onDelete"}`. `onDelete: "block"` = the other list's row can't be removed while rows point at it (the remove op then fails by design); `cascade` removes the dependants; `detach` clears the link.
- Rules: `model.<list>.required` (fields that must be set) and `checks` (`rule` over `/$row/<field>`, `message`) run only when the add/patch op has `"submit": true`; `unique` for no duplicates.
- State machine: `model.<list>.states` `{"field","start","moves"}`; `moves.<from>.<to>` lists the fields required to enter `<to>`. Change state with `patch` setting the field to a state named in `moves`; not-allowed moves fail. Every state must be reachable from `start`.
- Totals: `computed` `/path` entries with `sum`/`count`(`where`)/`avg`/`min`/`max`; show with `Stat` (`currency` for money).
- Reminders: `schedule` `[{"run": "<action>", "every": "hour|day|week|month", "at": "HH:MM"}]` runs an action that uses `{"native": "notify"}` (permission `notify`); the action must not need the screen.
- Every action writes the data it is named for (`add`/`patch`/`set`/`inc` on a path that exists in the starting data); an action that changes nothing is flagged `[D-nodata]`.
- Sharing: `"shares": ["<list>"]` in `utopia` offers a list to other apps; several people in one app use `utopia.session`.
- Scripts do not run here. Use ops, `computed`, `@call` functions.

```json
{
 "name": "Repair Shop",
 "description": "Customers and their repair jobs, with a status, a total and a daily reminder.",
 "utopia": {
  "v": 1,
  "id": "repair-shop",
  "icon": "\ud83d\udd27",
  "category": "Work",
  "permissions": [
   "notify"
  ],
  "lists": {
   "customers": {
    "name": "text",
    "phone": "text"
   },
   "jobs": {
    "item": "text",
    "customer": "id",
    "status": "text",
    "price": "number",
    "due": "date"
   }
  },
  "model": {
   "jobs": {
    "relations": {
     "customer": {
      "to": "customers",
      "kind": "one-to-many",
      "onDelete": "block"
     }
    },
    "required": [
     "item",
     "customer"
    ],
    "checks": [
     {
      "fields": [
       "price"
      ],
      "rule": {
       "@call": "gte",
       "args": {
        "a": {
         "@path": "/$row/price"
        },
        "b": 0
       }
      },
      "message": "Price can't be negative"
     }
    ],
    "states": {
     "field": "status",
     "start": "open",
     "moves": {
      "open": {
       "working": []
      },
      "working": {
       "done": [
        "price"
       ],
       "open": []
      },
      "done": {
       "open": []
      }
     }
    }
   }
  },
  "computed": {
   "/owed": {
    "@call": "sum",
    "args": {
     "list": {
      "@path": "/jobs"
     },
     "field": "price"
    }
   },
   "/openCount": {
    "@call": "count",
    "args": {
     "list": {
      "@path": "/jobs"
     },
     "where": {
      "status": "open"
     }
    }
   }
  },
  "schedule": [
   {
    "run": "digest",
    "every": "day",
    "at": "08:00"
   }
  ],
  "actions": {
   "addCustomer": [
    {
     "add": "/customers",
     "item": {
      "name": {
       "@path": "/cName"
      },
      "phone": ""
     }
    },
    {
     "set": "/cName",
     "to": ""
    }
   ],
   "addJob": [
    {
     "add": "/jobs",
     "item": {
      "item": {
       "@path": "/jItem"
      },
      "customer": {
       "@path": "/jCustomer"
      },
      "status": "open",
      "price": 0,
      "due": "2027-01-15"
     },
     "submit": true
    },
    {
     "set": "/jItem",
     "to": ""
    }
   ],
   "start": [
    {
     "patch": "/jobs",
     "id": {
      "@path": "/$event/id"
     },
     "with": {
      "status": "working"
     }
    }
   ],
   "finish": [
    {
     "patch": "/jobs",
     "id": {
      "@path": "/$event/id"
     },
     "with": {
      "status": "done",
      "price": 50
     }
    }
   ],
   "dropCustomer": [
    {
     "remove": "/customers",
     "id": {
      "@path": "/$event/id"
     }
    }
   ],
   "digest": [
    {
     "native": "notify",
     "args": {
      "id": "repair-digest",
      "title": "Repair Shop",
      "body": {
       "@call": "formatString",
       "args": {
        "value": "${/openCount} jobs waiting"
       }
      }
     }
    }
   ]
  }
 },
 "messages": [
  {
   "version": "1.0",
   "createSurface": {
    "surfaceId": "home",
    "catalogId": "https://utopia.dev/catalog/v1",
    "dataModel": {
     "cName": "",
     "jItem": "",
     "jCustomer": "c1",
     "customers": [
      {
       "id": "c1",
       "at": "2026-12-01T09:00:00.000Z",
       "name": "Ana",
       "phone": "555-0100"
      }
     ],
     "jobs": [
      {
       "id": "j1",
       "at": "2026-12-01T09:00:00.000Z",
       "item": "Bike chain",
       "customer": "c1",
       "status": "open",
       "price": 0,
       "due": "2027-01-15"
      }
     ]
    },
    "components": [
     {
      "id": "root",
      "component": "Column",
      "children": [
       "title",
       "owed",
       "cname",
       "addc",
       "custs",
       "jitem",
       "jcust",
       "addj",
       "jobs"
      ]
     },
     {
      "id": "title",
      "component": "Text",
      "text": "# Repair Shop"
     },
     {
      "id": "owed",
      "component": "Stat",
      "label": "Billed",
      "value": {
       "@path": "/owed"
      },
      "currency": "USD"
     },
     {
      "id": "cname",
      "component": "TextField",
      "label": "Customer name",
      "value": {
       "@path": "/cName"
      }
     },
     {
      "id": "addc",
      "component": "Button",
      "variant": "primary",
      "child": "addc_t",
      "action": {
       "event": {
        "name": "addCustomer"
       }
      }
     },
     {
      "id": "addc_t",
      "component": "Text",
      "text": "Add customer"
     },
     {
      "id": "custs",
      "component": "List",
      "children": {
       "componentId": "crow",
       "path": "/customers"
      }
     },
     {
      "id": "crow",
      "component": "Row",
      "align": "center",
      "children": [
       "crow_t",
       "crow_x"
      ]
     },
     {
      "id": "crow_t",
      "component": "Text",
      "text": {
       "@path": "name"
      },
      "weight": 1
     },
     {
      "id": "crow_x",
      "component": "Button",
      "variant": "danger",
      "child": "crow_x_t",
      "action": {
       "event": {
        "name": "dropCustomer",
        "context": {
         "id": {
          "@path": "id"
         }
        }
       }
      }
     },
     {
      "id": "crow_x_t",
      "component": "Text",
      "text": "Remove"
     },
     {
      "id": "jitem",
      "component": "TextField",
      "label": "What needs fixing",
      "value": {
       "@path": "/jItem"
      }
     },
     {
      "id": "jcust",
      "component": "TextField",
      "label": "Customer id",
      "value": {
       "@path": "/jCustomer"
      }
     },
     {
      "id": "addj",
      "component": "Button",
      "variant": "primary",
      "child": "addj_t",
      "action": {
       "event": {
        "name": "addJob"
       }
      }
     },
     {
      "id": "addj_t",
      "component": "Text",
      "text": "Add job"
     },
     {
      "id": "jobs",
      "component": "List",
      "children": {
       "componentId": "jrow",
       "path": "/jobs"
      }
     },
     {
      "id": "jrow",
      "component": "Row",
      "align": "center",
      "children": [
       "jrow_t",
       "jrow_s",
       "jrow_a",
       "jrow_b"
      ]
     },
     {
      "id": "jrow_t",
      "component": "Text",
      "text": {
       "@path": "item"
      },
      "weight": 1
     },
     {
      "id": "jrow_s",
      "component": "Text",
      "text": {
       "@path": "status"
      }
     },
     {
      "id": "jrow_a",
      "component": "Button",
      "child": "jrow_a_t",
      "action": {
       "event": {
        "name": "start",
        "context": {
         "id": {
          "@path": "id"
         }
        }
       }
      }
     },
     {
      "id": "jrow_a_t",
      "component": "Text",
      "text": "Start"
     },
     {
      "id": "jrow_b",
      "component": "Button",
      "child": "jrow_b_t",
      "action": {
       "event": {
        "name": "finish",
        "context": {
         "id": {
          "@path": "id"
         }
        }
       }
      }
     },
     {
      "id": "jrow_b_t",
      "component": "Text",
      "text": "Finish"
     }
    ]
   }
  }
 ]
}
```

## Games (no scripts): one Game component ("Dodge Drops")
A game is ONE `Game` component whose `game` prop is data: `world`, `entities`, `templates`, `input`, `rules` (triggers `every`, `on collide`, `on input`, `when`; effects `set`, `inc`, `spawn`, `remove`, `score`, `win`, `lose`, `level`). Lives and turns are `values` changed by `inc`; the score is `score`; `onEnd` runs an app action with `/$event/score` (save the best score in a list). Board, card or turn games use the same component: put pieces as entities or `values`, advance turns with `on input` rules and a `/v/turn` value; keep any other screens as normal UI.

```json
{
 "name": "Dodge Drops",
 "description": "Slide left and right, dodge the drops, survive 20 seconds.",
 "utopia": {
  "v": 1,
  "id": "dodge-drops",
  "icon": "\ud83c\udf27\ufe0f",
  "category": "Games",
  "lists": {
   "scores": {
    "points": "number"
   }
  },
  "actions": {
   "end": [
    {
     "add": "/scores",
     "item": {
      "points": {
       "@path": "/$event/score"
      }
     }
    },
    {
     "set": "/last",
     "to": {
      "@path": "/$event/score"
     }
    }
   ]
  }
 },
 "messages": [
  {
   "version": "1.0",
   "createSurface": {
    "surfaceId": "home",
    "catalogId": "https://utopia.dev/catalog/v1",
    "dataModel": {
     "last": 0,
     "scores": [],
     "score": 0
    },
    "components": [
     {
      "id": "root",
      "component": "Column",
      "children": [
       "play",
       "best"
      ]
     },
     {
      "id": "play",
      "component": "Game",
      "label": "Dodge Drops: slide to avoid the drops",
      "width": 240,
      "score": {
       "@path": "/score"
      },
      "onEnd": {
       "event": {
        "name": "end"
       }
      },
      "game": {
       "seed": 4,
       "world": {
        "w": 240,
        "h": 320,
        "background": "#102a43"
       },
       "values": {
        "lives": 3
       },
       "entities": [
        {
         "id": "me",
         "tags": [
          "player"
         ],
         "x": 120,
         "y": 296,
         "w": 36,
         "h": 14,
         "sprite": {
          "shape": "rect",
          "fill": "#f0b429"
         },
         "body": {
          "type": "kinematic"
         }
        }
       ],
       "templates": {
        "drop": {
         "tags": [
          "drop"
         ],
         "x": {
          "@call": "randInt",
          "args": {
           "min": 10,
           "max": 230
          }
         },
         "y": 0,
         "vy": 90,
         "w": 16,
         "h": 16,
         "sprite": {
          "shape": "circle",
          "fill": "#7dd3fc"
         },
         "body": {
          "type": "kinematic",
          "sensor": true
         }
        }
       },
       "input": [
        {
         "from": "key:ArrowLeft",
         "to": "left"
        },
        {
         "from": "key:ArrowRight",
         "to": "right"
        },
        {
         "from": "swipe:left",
         "to": "left"
        },
        {
         "from": "swipe:right",
         "to": "right"
        }
       ],
       "rules": [
        {
         "every": "tick",
         "for": "player",
         "then": [
          {
           "set": "/self/vx",
           "to": {
            "@call": "mul",
            "args": {
             "a": {
              "@call": "sub",
              "args": {
               "a": {
                "@path": "/input/right"
               },
               "b": {
                "@path": "/input/left"
               }
              }
             },
             "b": 200
            }
           }
          }
         ]
        },
        {
         "every": 0.6,
         "then": [
          {
           "spawn": "drop"
          }
         ]
        },
        {
         "every": 1,
         "then": [
          {
           "score": 1
          }
         ]
        },
        {
         "on": "collide",
         "tags": [
          "player",
          "drop"
         ],
         "then": [
          {
           "remove": "b"
          },
          {
           "inc": "/v/lives",
           "by": -1
          },
          {
           "if": {
            "@call": "lte",
            "args": {
             "a": {
              "@path": "/v/lives"
             },
             "b": 0
            }
           },
           "then": [
            {
             "lose": true
            }
           ]
          }
         ]
        },
        {
         "when": {
          "@call": "gte",
          "args": {
           "a": {
            "@path": "/score"
           },
           "b": 20
          }
         },
         "then": [
          {
           "win": true
          }
         ]
        }
       ]
      }
     },
     {
      "id": "best",
      "component": "Stat",
      "label": "Last score",
      "value": {
       "@path": "/last"
      }
     }
    ]
   }
  }
 ]
}
```
