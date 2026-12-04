# API review checklist

- Required fields, empty strings and null values
- Numeric minimum/maximum boundaries
- Invalid identifiers and missing resources
- Correct Content-Type and form encoding
- Pagination and duplicate submissions where relevant
- Assertions for status, body shape and error details

Keep credentials as variable names, never resolved values. State which cases
are suggestions and which results were supplied by the user.
