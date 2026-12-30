# Changelog

## [0.4.6](https://github.com/chrisgocode/contextus/compare/v0.4.5...v0.4.6) (2026-12-30)


### Bug Fixes

* **auth:** keep a Google sign-in going when a page load refreshes the token ([#347](https://github.com/chrisgocode/contextus/issues/347)) ([b5b16cf](https://github.com/chrisgocode/contextus/commit/b5b16cf6533c5a1bbff7015f7328b424e3471ce5))
* **auth:** stop a stale tab from signing out another tab's new sign-in ([#352](https://github.com/chrisgocode/contextus/issues/352)) ([c75b4f9](https://github.com/chrisgocode/contextus/commit/c75b4f94c6ddbd0d60cb3e5338cb5af1a5815a89))
* **ci:** set the e2e backend's env before its first Convex push ([#328](https://github.com/chrisgocode/contextus/issues/328)) ([268214d](https://github.com/chrisgocode/contextus/commit/268214d58a9dc5f4a5d5d2d6cc502d6b0aa002d7))
* **deps:** update Convex Auth to 0.0.100 for security fixes ([#356](https://github.com/chrisgocode/contextus/issues/356)) ([da41347](https://github.com/chrisgocode/contextus/commit/da413477d2d2e664a650ddeb07e129ba47be61b2))
* **guest:** say when sign-ups are rate limited and create one Guest per join ([#337](https://github.com/chrisgocode/contextus/issues/337)) ([7268212](https://github.com/chrisgocode/contextus/commit/726821253d46f337a0f270c6982cdf157fdefb30))
* **profile:** count activity by the player's own days and keep the newest ([#343](https://github.com/chrisgocode/contextus/issues/343)) ([6e5281f](https://github.com/chrisgocode/contextus/commit/6e5281f57a8077b4ef60b526439a4c2478342361))
* **profile:** keep a chosen name and page through sign-in and rename ([#336](https://github.com/chrisgocode/contextus/issues/336)) ([043bc21](https://github.com/chrisgocode/contextus/commit/043bc21ade85c6a994c0daad6f1b1759e8417c02))
* retry a failed local setup and correct misspelled username words ([#348](https://github.com/chrisgocode/contextus/issues/348)) ([3eea4db](https://github.com/chrisgocode/contextus/commit/3eea4db84e2b2de9c7951c01e07fa608e440aed0))
* **rooms:** respect a leave from another tab and clear expired Guests' time zone ([#344](https://github.com/chrisgocode/contextus/issues/344)) ([782ed83](https://github.com/chrisgocode/contextus/commit/782ed834672c327ab3a646d9013a439389428e34))
* show the not-found page for a badly encoded address ([#372](https://github.com/chrisgocode/contextus/issues/372)) ([efed092](https://github.com/chrisgocode/contextus/commit/efed092cf18e2136ed5164f7cce356e6a24de3ed))
* **telemetry:** tag events after a PostHog reset and mark early crashes unhandled ([#338](https://github.com/chrisgocode/contextus/issues/338)) ([d9e408c](https://github.com/chrisgocode/contextus/commit/d9e408cc2f2b5274e2dfd42bcef6eeef7135ac02))
* **ui:** correct singular copy, achievement progress and Invite toasts ([#346](https://github.com/chrisgocode/contextus/issues/346)) ([fd4cb2b](https://github.com/chrisgocode/contextus/commit/fd4cb2bf65b5e2797a40eedeeb3a8f17e69a9c33))


### Performance Improvements

* **analytics:** turn off unused PostHog heatmaps, surveys and flags ([#330](https://github.com/chrisgocode/contextus/issues/330)) ([eb807d3](https://github.com/chrisgocode/contextus/commit/eb807d37d1ffbee49cdf3a61943e52f62fec3483))
* **convex:** cache a new word's distance in the turn that records it ([#342](https://github.com/chrisgocode/contextus/issues/342)) ([35333c1](https://github.com/chrisgocode/contextus/commit/35333c1a9327b7c27669c714a12d0f55e2dbfa57))
* **convex:** drop the unused feature flag refresh cron ([#345](https://github.com/chrisgocode/contextus/issues/345)) ([6f0c695](https://github.com/chrisgocode/contextus/commit/6f0c695ce489d505a379412c98f6b0e944941ad7))
* **convex:** pair independent reads on the Guess path ([#358](https://github.com/chrisgocode/contextus/issues/358)) ([80419e0](https://github.com/chrisgocode/contextus/commit/80419e04e176760cf0b328acbee6a7bca0debac3))
* **convex:** run the room cleanup cron without an action ([#349](https://github.com/chrisgocode/contextus/issues/349)) ([cd6f4b6](https://github.com/chrisgocode/contextus/commit/cd6f4b66ec95cc3e47c2333a1338665011a0a602))
* **e2e:** purge test accounts over HTTP on a local backend ([#322](https://github.com/chrisgocode/contextus/issues/322)) ([62b0f91](https://github.com/chrisgocode/contextus/commit/62b0f91b4c2085b1b1103bbb685631dd2dc0c639))
* **home:** load the Room before opening it from Home ([#367](https://github.com/chrisgocode/contextus/issues/367)) ([c1a3aaa](https://github.com/chrisgocode/contextus/commit/c1a3aaaff15577ed80386d48c677a3d76f936fd4))
* **home:** show active rooms in the page's first HTML ([#373](https://github.com/chrisgocode/contextus/issues/373)) ([f53fab8](https://github.com/chrisgocode/contextus/commit/f53fab87b6f3aba330942e090223980844b5dc6c))
* **home:** show Profile or Sign in in the page's first HTML ([#363](https://github.com/chrisgocode/contextus/issues/363)) ([fcd2f20](https://github.com/chrisgocode/contextus/commit/fcd2f202484e1090151dafeb8b59154946d5b27e)), closes [#223](https://github.com/chrisgocode/contextus/issues/223)
* load uploaded profile pictures at the size they are shown ([#375](https://github.com/chrisgocode/contextus/issues/375)) ([b618fba](https://github.com/chrisgocode/contextus/commit/b618fba205fd47954a8d6da2ff73ce63414e46a5))
* **profile:** show a player's profile in the page's first HTML ([#368](https://github.com/chrisgocode/contextus/issues/368)) ([1746df0](https://github.com/chrisgocode/contextus/commit/1746df05ad8d9c08d33ec6d4b081f624d8b6bed7))
* **profile:** shrink a profile picture before uploading it ([#371](https://github.com/chrisgocode/contextus/issues/371)) ([7befaee](https://github.com/chrisgocode/contextus/commit/7befaee6c6f1aabf05278d631fdec0e3ffc00565))
* reconnect in seconds when the connection dies silently ([#360](https://github.com/chrisgocode/contextus/issues/360)) ([96f1b55](https://github.com/chrisgocode/contextus/commit/96f1b55de524b2f875218c85ef8999da6c70604b))
* **rooms:** answer a repeated guess from the browser's guess log ([#366](https://github.com/chrisgocode/contextus/issues/366)) ([d1ec7cf](https://github.com/chrisgocode/contextus/commit/d1ec7cfdf7d9233dcb878110e5d4468f49d74fc6))
* **rooms:** keep a long guess list smooth on slow phones ([#365](https://github.com/chrisgocode/contextus/issues/365)) ([6751e99](https://github.com/chrisgocode/contextus/commit/6751e99acaea073c5f1d1ec88e89c6fab4e5dacd))
* **rooms:** load played history only for the host ([#354](https://github.com/chrisgocode/contextus/issues/354)) ([cfc8c39](https://github.com/chrisgocode/contextus/commit/cfc8c3961cd0b9dffbfeffd9acdea7e254519341))
* **rooms:** read members first when listing recent groups ([#351](https://github.com/chrisgocode/contextus/issues/351)) ([773dede](https://github.com/chrisgocode/contextus/commit/773dede7ea20c9942df8149a32b695fc0cf58572))
* **rooms:** show how a Game ended in the update that ends it ([#357](https://github.com/chrisgocode/contextus/issues/357)) ([c4fa577](https://github.com/chrisgocode/contextus/commit/c4fa5778616b07dd154b41290fbebe36131ad0c1))
* **rooms:** show the Room or join prompt in the page's first HTML ([#362](https://github.com/chrisgocode/contextus/issues/362)) ([6dd6e83](https://github.com/chrisgocode/contextus/commit/6dd6e83e79abf37b2e9c23af19110bf3cae84ace))
* **rooms:** skip friend lookups for a Guest viewer ([#359](https://github.com/chrisgocode/contextus/issues/359)) ([ff28d77](https://github.com/chrisgocode/contextus/commit/ff28d77739250d4f89ebadd231453fe6eaeb0412))
* **sentry:** sample 10% of server and edge traces ([#329](https://github.com/chrisgocode/contextus/issues/329)) ([6c24127](https://github.com/chrisgocode/contextus/commit/6c2412782cdd5795abc5687c57619e7243c1ce4a)), closes [#78](https://github.com/chrisgocode/contextus/issues/78)
* **sentry:** stop tracing the version poll ([#353](https://github.com/chrisgocode/contextus/issues/353)) ([1f3c61d](https://github.com/chrisgocode/contextus/commit/1f3c61db0dac5727f8e6fb8733b8527d657a7ca1))
* **test:** cap Vitest at four workers on larger machines ([#327](https://github.com/chrisgocode/contextus/issues/327)) ([40f7af0](https://github.com/chrisgocode/contextus/commit/40f7af06a460cd809ce08897a14dc65a095c9a58))
* **test:** collect coverage only when asked ([#326](https://github.com/chrisgocode/contextus/issues/326)) ([d51c759](https://github.com/chrisgocode/contextus/commit/d51c75987d8f05ed572798971f327ac24bb6faa2))

## [0.4.5](https://github.com/chrisgocode/contextus/compare/v0.4.4...v0.4.5) (2026-12-28)


### chore

* release 0.4.5 ([#321](https://github.com/chrisgocode/contextus/issues/321)) ([e9504f1](https://github.com/chrisgocode/contextus/commit/e9504f1fd285c6bd33c025d2aa9c2c77f2bf435e))


### Features

* **seo:** add search guides, link previews and structured data ([#319](https://github.com/chrisgocode/contextus/issues/319)) ([a04e710](https://github.com/chrisgocode/contextus/commit/a04e710d2f33890a3e069fa38538cc677662b7ad))

## [0.4.4](https://github.com/chrisgocode/contextus/compare/v0.4.3...v0.4.4) (2026-12-27)


### Bug Fixes

* give each PR preview one URL so sign-in survives a push ([#312](https://github.com/chrisgocode/contextus/issues/312)) ([655ef77](https://github.com/chrisgocode/contextus/commit/655ef770e6ec9176788ef15bdb158676b801af73))


### Performance Improvements

* cut Convex database I/O on guesses and presence ([#318](https://github.com/chrisgocode/contextus/issues/318)) ([b4a5151](https://github.com/chrisgocode/contextus/commit/b4a5151e8324d252a9c0496febdadee13327ba2b))


### Dependencies

* bump jsdom from 30.1.3 to 31.3.0 ([#308](https://github.com/chrisgocode/contextus/issues/308)) ([1a6b9e3](https://github.com/chrisgocode/contextus/commit/1a6b9e3a496285d8d17017cfe7b8036e33298eb6))
* bump the actions group across 1 directory with 3 updates ([#310](https://github.com/chrisgocode/contextus/issues/310)) ([e70d301](https://github.com/chrisgocode/contextus/commit/e70d301df81cdc661c3950666063ba16da63866a))
* bump the actions group with 2 updates ([#315](https://github.com/chrisgocode/contextus/issues/315)) ([dbbb53a](https://github.com/chrisgocode/contextus/commit/dbbb53aeb4957bba910edb5230ebccf1d9f61a4b))
* bump the minor-and-patch group across 1 directory with 28 updates ([#317](https://github.com/chrisgocode/contextus/issues/317)) ([275bd74](https://github.com/chrisgocode/contextus/commit/275bd74229da8cfa9f77fdfa54595508795cb4ba))

## [0.4.3](https://github.com/chrisgocode/contextus/compare/v0.4.2...v0.4.3) (2026-11-06)


### Bug Fixes

* enable build typecheck on Release Please PRs ([#302](https://github.com/chrisgocode/contextus/issues/302)) ([a9cd5e4](https://github.com/chrisgocode/contextus/commit/a9cd5e428a67a8111b1736b6a244eb0b6601bed4))
* reinstall Vercel dependencies from the frozen lockfile ([#304](https://github.com/chrisgocode/contextus/issues/304)) ([aae0e50](https://github.com/chrisgocode/contextus/commit/aae0e50f7e6a8bfc07c31b434cd2f2ca8ed436c2))

## [0.4.2](https://github.com/chrisgocode/contextus/compare/v0.4.1...v0.4.2) (2026-11-05)


### Bug Fixes

* align Convex typecheck with ES2024 test APIs ([#300](https://github.com/chrisgocode/contextus/issues/300)) ([d817673](https://github.com/chrisgocode/contextus/commit/d817673019dcb161bb83ce889a23538029ee4d14))


### Performance Improvements

* **guesses:** share player metadata in live guess lists ([#299](https://github.com/chrisgocode/contextus/issues/299)) ([6d56178](https://github.com/chrisgocode/contextus/commit/6d561781fbea37fb8c1fabd6c083799a44a94885))

## [0.4.1](https://github.com/chrisgocode/contextus/compare/v0.4.0...v0.4.1) (2026-11-05)


### Bug Fixes

* **deps:** patch critical Next.js and DOMPurify advisories, update dependencies ([#265](https://github.com/chrisgocode/contextus/issues/265)) ([2bdd9d3](https://github.com/chrisgocode/contextus/commit/2bdd9d38266173dc98ed3d638abfe999bf7d66a8))
* **telemetry:** guard deferred identity and model initialization ([#296](https://github.com/chrisgocode/contextus/issues/296)) ([c61b005](https://github.com/chrisgocode/contextus/commit/c61b005aaf023077b8b43ff00cab11a609c2cd9b))


### Dependencies

* bump the actions group with 2 updates ([#297](https://github.com/chrisgocode/contextus/issues/297)) ([7cbc55b](https://github.com/chrisgocode/contextus/commit/7cbc55b0a723941a603ba28bc01ffc75f5b28e77))
* bump the actions group with 3 updates ([#261](https://github.com/chrisgocode/contextus/issues/261)) ([21361b2](https://github.com/chrisgocode/contextus/commit/21361b23586373b25a88a9ed7a41b5efca6d3047))

## [0.4.0](https://github.com/chrisgocode/contextus/compare/v0.3.3...v0.4.0) (2026-10-18)


### Features

* friend requests and the friends panel ([#248](https://github.com/chrisgocode/contextus/issues/248)) ([93c90b7](https://github.com/chrisgocode/contextus/commit/93c90b7498dc3d5e95f7f5d34ef3dc49fa0c1e2b))
* Friend status and Join ([#253](https://github.com/chrisgocode/contextus/issues/253)) ([81b026d](https://github.com/chrisgocode/contextus/commit/81b026d428fab0fe913e69878c0a694b88229158))
* invite Friends from inside a Room ([#251](https://github.com/chrisgocode/contextus/issues/251)) ([09a8f9a](https://github.com/chrisgocode/contextus/commit/09a8f9a319cdddef3983b462e8f7b3ea3948d628))
* more ways to add Friends, and unfriending ([#252](https://github.com/chrisgocode/contextus/issues/252)) ([6ed353f](https://github.com/chrisgocode/contextus/commit/6ed353ff0d1a8129cce24238f505118efdfc02d4))
* Play with friends ([#256](https://github.com/chrisgocode/contextus/issues/256)) ([a2fe609](https://github.com/chrisgocode/contextus/commit/a2fe60905c9fe5be3c5e283e28717da5225290c6))
* unfriending ends open Invites ([#255](https://github.com/chrisgocode/contextus/issues/255)) ([3a7280d](https://github.com/chrisgocode/contextus/commit/3a7280d8cd83d4520efeeba528e10d252bc65338))


### Bug Fixes

* point Play again at a group's active Room ([#249](https://github.com/chrisgocode/contextus/issues/249)) ([e0019fc](https://github.com/chrisgocode/contextus/commit/e0019fc4c60216cc0fb14065e15439327bcafc82))


### Dependencies

* bump next ([#238](https://github.com/chrisgocode/contextus/issues/238)) ([bbb82dc](https://github.com/chrisgocode/contextus/commit/bbb82dc116f244c2b84e0a6990619dc85daa1429))
* bump the actions group with 2 updates ([#239](https://github.com/chrisgocode/contextus/issues/239)) ([bcebe23](https://github.com/chrisgocode/contextus/commit/bcebe23a30d3a3a4e05089c1a1ede490435b540e))
* bump the minor-and-patch group with 10 updates ([#240](https://github.com/chrisgocode/contextus/issues/240)) ([970301a](https://github.com/chrisgocode/contextus/commit/970301a4e96007cefe437eb8e0907a430a26bf74))

## [0.3.3](https://github.com/chrisgocode/contextus/compare/v0.3.2...v0.3.3) (2026-10-10)


### Dependencies

* bump the minor-and-patch group across 1 directory with 12 updates ([#226](https://github.com/chrisgocode/contextus/issues/226)) ([c6f0165](https://github.com/chrisgocode/contextus/commit/c6f0165bff49f9e0cf645ed4ea1788fc0bcf9335))


### Build System

* deploy labelled PRs to Convex and Vercel previews with Google sign-in ([#232](https://github.com/chrisgocode/contextus/issues/232)) ([7aec747](https://github.com/chrisgocode/contextus/commit/7aec74737df6d275bea7c7ea3f86723dd3b24501))

## [0.3.2](https://github.com/chrisgocode/contextus/compare/v0.3.1...v0.3.2) (2026-10-10)


### Build System

* forward Google sign-in from production to PR previews ([#230](https://github.com/chrisgocode/contextus/issues/230)) ([ca4218f](https://github.com/chrisgocode/contextus/commit/ca4218f9f7926ca243c4e8112bad9017c7f7b68b))

## [0.3.1](https://github.com/chrisgocode/contextus/compare/v0.3.0...v0.3.1) (2026-10-10)


### Bug Fixes

* judge Pending request liveness in one module ([#217](https://github.com/chrisgocode/contextus/issues/217)) ([0286a46](https://github.com/chrisgocode/contextus/commit/0286a46bab32971238feb64854edd55daea7b9c4))
* reject turns and Pending requests after a Room ends ([#215](https://github.com/chrisgocode/contextus/issues/215)) ([2f99f70](https://github.com/chrisgocode/contextus/commit/2f99f708e37298b0ede7e1c22401e58eba4113da)), closes [#213](https://github.com/chrisgocode/contextus/issues/213)
* show requests waiting on the Host above the guess list ([#225](https://github.com/chrisgocode/contextus/issues/225)) ([a87f479](https://github.com/chrisgocode/contextus/commit/a87f479d1c08765a997528fde7cb11c535414124))
* start hint countdown from now and show the requester's avatar on pending hints ([#224](https://github.com/chrisgocode/contextus/issues/224)) ([2083ba9](https://github.com/chrisgocode/contextus/commit/2083ba9cbfb06e52fd481a26b1a2f111c43a685c))
* **ui:** match page margins to the home page ([#205](https://github.com/chrisgocode/contextus/issues/205)) ([e2537b1](https://github.com/chrisgocode/contextus/commit/e2537b12fd592d8dc8a779991d6d852aff4b590f))


### Performance Improvements

* add Vercel Speed Insights ([#207](https://github.com/chrisgocode/contextus/issues/207)) ([ffb94d3](https://github.com/chrisgocode/contextus/commit/ffb94d35b99702224e0356d90946445a26821505))

## [0.3.0](https://github.com/chrisgocode/contextus/compare/v0.2.0...v0.3.0) (2026-10-03)


### Features

* **rooms:** move hint, give-up and request controls into an Assist sheet ([#199](https://github.com/chrisgocode/contextus/issues/199)) ([fabb341](https://github.com/chrisgocode/contextus/commit/fabb3412bb3513b6f295e894cb965a733689885c))
* **rooms:** show a requester their pending hint or give-up in the guess list ([#194](https://github.com/chrisgocode/contextus/issues/194)) ([90b8c20](https://github.com/chrisgocode/contextus/commit/90b8c2055ea22a0c34beb8e575cdb03b0dfd7a84))
* **rooms:** show the Host's requests above the guess list ([#197](https://github.com/chrisgocode/contextus/issues/197)) ([8c7d45a](https://github.com/chrisgocode/contextus/commit/8c7d45aa15b30301fc0902c6c1706db403c65c60))


### Bug Fixes

* **security:** rate limit Contexto traffic and Guest sign-ups ([#176](https://github.com/chrisgocode/contextus/issues/176)) ([2c33a68](https://github.com/chrisgocode/contextus/commit/2c33a683e3704709ab4818cc3074333e76b3b659))
* **setup:** read .env.local directly instead of checking existence first ([#204](https://github.com/chrisgocode/contextus/issues/204)) ([381ea11](https://github.com/chrisgocode/contextus/commit/381ea11a0cc2fc6922e9a5f6af7930dc509cf669))


### Dependencies

* bump @sentry/nextjs from 10.75.0 to 11.0.0 ([#202](https://github.com/chrisgocode/contextus/issues/202)) ([baa7a3a](https://github.com/chrisgocode/contextus/commit/baa7a3a372e3303893bf98d1e1bdbae1f3a87d76))
* bump the minor-and-patch group across 1 directory with 2 updates ([#201](https://github.com/chrisgocode/contextus/issues/201)) ([806b711](https://github.com/chrisgocode/contextus/commit/806b7113e3a85c2ff5697dbc662127ac642dcfcb))


### Build System

* **deps-dev:** bump dotenv from 17.4.2 to 18.0.4 ([#88](https://github.com/chrisgocode/contextus/issues/88)) ([26d34e1](https://github.com/chrisgocode/contextus/commit/26d34e19fb8fcb572459e74dff177232baf3a914))
* **deps:** bump the minor-and-patch group across 1 directory with 7 updates ([#196](https://github.com/chrisgocode/contextus/issues/196)) ([a2b68f3](https://github.com/chrisgocode/contextus/commit/a2b68f33565c9d15c31511c9374e81b1e8eddf51))

## [0.2.0](https://github.com/chrisgocode/contextus/compare/v0.1.1...v0.2.0) (2026-10-01)


### Features

* add generic and profile not-found pages ([#188](https://github.com/chrisgocode/contextus/issues/188)) ([a598422](https://github.com/chrisgocode/contextus/commit/a598422e7afb58ede0193381120b051944d7a7bb))


### Bug Fixes

* **analytics:** encode ingest proxy path so CodeQL sees it sanitized ([#192](https://github.com/chrisgocode/contextus/issues/192)) ([2e14d5e](https://github.com/chrisgocode/contextus/commit/2e14d5e5c623110c882cf79a92a99a3a63d3f946))
* **analytics:** keep ingest proxy requests on PostHog's host ([#187](https://github.com/chrisgocode/contextus/issues/187)) ([73bf0a6](https://github.com/chrisgocode/contextus/commit/73bf0a65c04d5a7e7188e919628cb017fda5b142))
* **e2e:** retry convex env set on OCC during first push ([#180](https://github.com/chrisgocode/contextus/issues/180)) ([13486d8](https://github.com/chrisgocode/contextus/commit/13486d8cec9159c325794d6dbf83a7fa9d1dbcae))
* **ui:** stop neutral room skeleton flashing on create and leave ([#185](https://github.com/chrisgocode/contextus/issues/185)) ([2f16240](https://github.com/chrisgocode/contextus/commit/2f16240f20b6dd8e3f221447b197e7293263e784))

## [0.1.1](https://github.com/chrisgocode/contextus/compare/v0.1.0...v0.1.1) (2026-09-28)


### Bug Fixes

* **a11y:** keyboard avatar upload, no modal auto-dismiss, single unlock announcement ([#166](https://github.com/chrisgocode/contextus/issues/166)) ([1d3c3f8](https://github.com/chrisgocode/contextus/commit/1d3c3f85aa1c33a5f45d9337b1d26f277eabe424))
* **e2e:** keep e2e scripts and account purge off production ([#175](https://github.com/chrisgocode/contextus/issues/175)) ([1c318ac](https://github.com/chrisgocode/contextus/commit/1c318acf18fecd63d675c4609b5c1996d09f2b5f))
* **security:** forbid framing and send baseline security headers ([#177](https://github.com/chrisgocode/contextus/issues/177)) ([5add294](https://github.com/chrisgocode/contextus/commit/5add2943033f0ad814be83e8b2a30f47ecd33bdc))
* **users:** cap avatar uploads and delete replaced files ([#174](https://github.com/chrisgocode/contextus/issues/174)) ([e5acf00](https://github.com/chrisgocode/contextus/commit/e5acf0092d04f1a1915921e39b4b8dd4786d2663))


### Performance Improvements

* **rooms:** bound listMine and room cleanup reads ([#165](https://github.com/chrisgocode/contextus/issues/165)) ([ce464a8](https://github.com/chrisgocode/contextus/commit/ce464a8ded2dd5d5cddd1f16a33155a4e32498a1))
