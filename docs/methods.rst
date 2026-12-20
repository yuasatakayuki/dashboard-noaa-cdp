Methods
=======

What is counted
---------------

For each UTC day and vendor, the collector downloads the near-real-time level-2
tarball that CDAAC publishes for NOAA-purchased data::

   https://data.cosmic.ucar.edu/gnss-ro/<vendor>/noaa/nrt/level2/<YYYY>/<DDD>/avnPrf_nrt_<YYYY>_<DDD>.tar.gz

and counts the ``avnPrf_*`` files inside, one per occultation, de-duplicated by
file name. The archive is streamed and never stored. No account is needed.

So the number shown is **how many profiles are publicly available on CDAAC for
that day**. It can differ from what NOAA received or paid for: profiles that
failed processing, arrived late, or were withheld are not in the public tarball.

Satellites
----------

Each profile file name starts with the receiver ID of the satellite that
observed it, for example ``avnPrf_S173.2026.352.01.41.C31_0001.0001_nc`` (Spire
satellite S173) or ``avnPrf_GN04...`` (PlanetiQ GNOMES-4). The satellite count
for a day is the number of different receiver IDs among that day's published
profiles, so it includes only satellites with at least one published profile.

Status values
-------------

``published``
   The tarball exists and was counted.
``not published yet``
   CDAAC returned 404: the day has not been processed yet, or the vendor has no
   data for it.
``fetch failed``
   The download failed after retries. The next run tries again.

Update schedule
---------------

A GitHub Actions job runs daily at 14:17 UTC. Each run recounts the last
three UTC days, so days that CDAAC publishes late are picked up, then rebuilds
this site.

Acknowledgement
---------------

GNSS-RO data are processed and distributed by the UCAR COSMIC Program (CDAAC)
and purchased by NOAA/NESDIS through the Commercial Data Program. This site is
an independent project and is not affiliated with NOAA, UCAR or the vendors.
