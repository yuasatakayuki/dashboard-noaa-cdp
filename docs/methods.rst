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
three UTC days, so days that CDAAC publishes late are picked up, then commits
``data/daily_counts.csv`` and rebuilds this site.

Source code
-----------

`github.com/yuasatakayuki/dashboard-noaa-cdp
<https://github.com/yuasatakayuki/dashboard-noaa-cdp>`_. The raw counts are in
`data/daily_counts.csv
<https://github.com/yuasatakayuki/dashboard-noaa-cdp/blob/main/data/daily_counts.csv>`_.

Acknowledgement
---------------

GNSS-RO data are processed and distributed by the UCAR COSMIC Program (CDAAC)
and purchased by NOAA/NESDIS through the Commercial Data Program. This site is
an independent project and is not affiliated with NOAA, UCAR or the vendors.
