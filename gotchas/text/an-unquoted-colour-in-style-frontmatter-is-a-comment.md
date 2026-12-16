# [core/style] An Unquoted `#` Colour in Style Frontmatter Is a Comment

- **Issue / Symptom**: A style skill with `color: #0b5fff` (or `primary: #0b5fff` under a frontmatter `brand:` profile) loads with that value `null`, so the profile fails its schema or the colour is missing.
- **Root Cause**: Style frontmatter is YAML (`parseFrontmatter`), where ` #` starts a comment. Inside a flow list (`[#0b5fff]`) the `#` follows `[`, not a space, so it is kept, which makes the mistake easy to miss.
- **Solution / Workaround**: Quote colours in frontmatter (`"#0b5fff"`), or keep profiles in `<domain>.json` files. `checkStyleSkill` / `pixerate-style check` report the resulting schema error with the field.
