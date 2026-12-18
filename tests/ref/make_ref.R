# Regenerates the reference CSVs from the official cffdrs R package.
# Run from the repo root:  Rscript tests/ref/make_ref.R   (needs: install.packages("cffdrs"))

.libPaths(c(path.expand("~/R/library"), .libPaths()))
suppressMessages(library(cffdrs))
data(test_fwi)
out <- fwi(test_fwi, init=data.frame(ffmc=85,dmc=6,dc=15,lat=40), batch=TRUE, lat.adjust=FALSE)
write.csv(out, "tests/ref/fwi_cffdrs.csv", row.names=FALSE)
fuels <- c("C1","C2","C3","C4","C5","C6","C7","D1","D2","M1","M2","M3","M4","S1","S2","S3","O1a","O1b")
g <- expand.grid(FuelType=fuels, FFMC=c(85,90,94), BUI=c(20,60,120), WS=c(5,15,30), GS=c(0,30), stringsAsFactors=FALSE)
g$id <- seq_len(nrow(g)); g$LAT <- 45; g$LONG <- -90; g$ELV <- 300; g$WD <- 0; g$Aspect <- 0
g$Dj <- 180; g$FMC <- 85; g$PC <- 50; g$PDF <- 35; g$cc <- 80; g$GFL <- 0.35; g$hr <- 24; g$CBH <- NA; g$CFL <- NA
r <- fbp(g, output="All")
m <- merge(g[,c("id","FuelType","FFMC","BUI","WS","GS")], r[,c("ID","ROS","HFI","CFB","SFC","TFC","ISI","RSO")], by.x="id", by.y="ID")
write.csv(m, "tests/ref/fbp_cffdrs.csv", row.names=FALSE)
cat("ok", nrow(out), nrow(m), "\n")
