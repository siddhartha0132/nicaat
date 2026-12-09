# Reference → code mapping

## AHA: `src/core/aha.ts`
| MATLAB reference (AHA.m) | NATURA | Notes |
|---|---|---|
| `r<1/3` diagonal: `RandNum = ceil(rand*(Dim-2)+1)` (Dim≥3) or `ceil(rand*(Dim-1)+1)` | `direction()` | d=2 → both axes; d=1 → degenerates to axial |
| `r>2/3` omnidirectional, else axial `ceil(rand*Dim)` | `direction()` | |
| `rand<0.5` guided: `max(VisitTable(i,:))`, ties → `min(PopFit(MUT_Index))` | `step()` | first index among ties with strictly lower fitness |
| `newPopPos = PopPos(Target) + randn*D.*(PopPos(i)-PopPos(Target))` | `guidedProposal()` | one scalar `randn` per proposal |
| territorial `PopPos(i) + randn*D.*PopPos(i)` | `territorialProposal()` | |
| `SpaceBound`: out-of-range coordinates re-sampled uniformly | `spaceBound()` | not clipping |
| visit table: row +1, target col 0 (guided), on improvement `VisitTable(:,i)=max(VisitTable,[],2)+1`, diag NaN | `bumpColumn()` | MATLAB `max` ignores NaN → `nanMax` |
| migration `mod(It,2*nPop)==0`: worst (max fitness) re-initialised | `step()` | +1 evaluation |
| `BestF` updated with `<` after each iteration; initial with `<=` | constructor / `step()` | |

## DBO: `src/core/dbo.ts`
| MATLAB reference (DBO.m) | NATURA | Notes |
|---|---|---|
| `pNum = round(pop*0.2)`; loops `pNum+1:12`, `13:19`, `20:pop` | `dboGroups()` | hard-coded for N=30; generalised to round(0.4N), round(19N/30) |
| `worse = x(B,:)` from current `fit` | `step()` | |
| `r2 = rand` once per iteration for the whole roller group | `step()` | |
| rolling `pX + 0.3*abs(pX-worse) + a*0.1*XX`, `a=1` if `rand>0.1` else −1 | `rollingProposal()` | |
| dancing `aaa=randperm(180,1)`; `pX + tan(aaa*pi/180).*abs(pX-XX)` | `dancingProposal()` | 0/90/180 guard is overwritten in the reference; reproduced |
| `R = 1 - t/M`; `Xnew1/2 = bestXX.*(1∓R)`, `Xnew11/22 = bestX.*(1∓R)`, all through `Bounds` | `step()` | `bestXX` = min of current `fit` after rollers |
| breeders `bestXX + rand(1,dim).*(pX-Xnew1) + rand(1,dim).*(pX-Xnew2)`, Bounds(Xnew1,Xnew2) | `step()` | reversed bounds → upper wins (tested) |
| foragers `pX + randn(1).*(pX-Xnew11) + rand(1,dim).*(pX-Xnew22)` | `step()` | scalar randn, vector rand |
| thieves `bestX + randn(1,dim).*(abs(pX-bestXX)+abs(pX-bestX))./2` | `step()` | S = 0.5 |
| `XX = pX`; greedy `pX` update; `fMin`/`bestX` from `pFit` | `step()` | |

## Verification status
* Hand-calculated fixtures (the spec's worked examples) are unit tests in `tests/engines.test.ts`.
* Determinism, evaluation counting, bound compliance, group coverage, special angles and signed-domain bounds are tested.
* **Not verified:** a side-by-side run against MATLAB. Bit-exact parity with MATLAB's RNG is not claimed; update logic and order are matched.
