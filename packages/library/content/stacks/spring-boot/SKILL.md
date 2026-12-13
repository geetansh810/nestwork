---
name: stack-spring-boot
description: "Conventions for Spring Boot / Java projects. Applies only if the repo's own CLAUDE.md does not say otherwise."
---

# Spring Boot / Java

The repo's CLAUDE.md and existing code come first. These are defaults for gaps.

Layers: controller, service, repository. Keep controllers thin; business rules live in services.

- Constructor injection only. No field injection.
- Validate request bodies with Bean Validation and return problem-details errors.
- Database changes go through Flyway or Liquibase migrations, never by hand.
- Tests: slice tests (`@WebMvcTest`, `@DataJpaTest`) first; full `@SpringBootTest` only when needed.
